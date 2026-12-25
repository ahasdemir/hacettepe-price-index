import pricesJson from '../../data/prices.json';
import surveyWeightsJson from '../../data/survey/weights.json';
import webtufeJson from '../../data/webtufe_and_weights.json';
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
  buildAllItemDefinitions,
  type ItemDefinition,
  type WebTufeChainIndices,
} from './itemRegistry';
import {
  buildWebTufeApparelSubgroups,
  normalizeSubgroupWeightsTo100,
  SUBGROUP_SPECS,
} from './subgroupCatalog';

export const DISPLAY_START_PERIOD = '2025-01' as const;
export const FIRST_CHAIN_LINK_YEAR = 2027;

const INTERNAL_START_YEAR = 2023;
const INTERNAL_BASE_PERIOD = '2023-01';

const ALL_GROUP_IDS: GroupId[] = [
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'bilgi_iletisim',
  'alkol_tutun',
  'egitim_kampus',
];

const COICOP_KEY_TO_GROUP_ID: Record<string, GroupId> = {
  gida: 'gida',
  gida_alkolsuz: 'gida',
  ulastirma: 'ulastirma',
  barinma: 'barinma',
  konut: 'barinma',
  yemekhane_kafe: 'yemekhane_kafe',
  lokanta_konaklama: 'yemekhane_kafe',
  giyim: 'giyim',
  giyim_ayakkabi: 'giyim',
  spor_kultur: 'spor_kultur',
  eglence_spor_kultur: 'spor_kultur',
  bilgi_iletisim: 'bilgi_iletisim',
  iletisim: 'bilgi_iletisim',
  alkol_tutun: 'alkol_tutun',
  egitim_kampus: 'egitim_kampus',
  egitim: 'egitim_kampus',
};

// Dynamic monthly periods: internal calculation starts at 2023-01 (for accurate 2025 YoY),
// while all exported report series start at DISPLAY_START_PERIOD (2025-01 = 100).
function detectLatestPeriod(): string {
  let maxPeriod: string = DISPLAY_START_PERIOD;
  for (const row of webtufeJson.webtufe_monthly) {
    if (typeof row.period === 'string' && /^\d{4}-\d{2}$/.test(row.period) && row.period > maxPeriod) {
      maxPeriod = row.period;
    }
  }
  const categories = pricesJson.categories as Record<
    string,
    { items?: Array<{ observations?: Array<{ date: string }> }> }
  >;
  for (const cat of Object.values(categories)) {
    for (const item of cat.items ?? []) {
      for (const obs of item.observations ?? []) {
        const ym = typeof obs.date === 'string' ? obs.date.slice(0, 7) : '';
        if (/^\d{4}-\d{2}$/.test(ym) && ym > maxPeriod) {
          maxPeriod = ym;
        }
      }
    }
  }
  return maxPeriod;
}

function detectLastDataUpdated(): string {
  const candidates: string[] = [];
  if (typeof pricesJson.metadata?.generated_at === 'string') {
    candidates.push(pricesJson.metadata.generated_at);
  }
  if (typeof webtufeJson.metadata?.fetched_at === 'string') {
    candidates.push(webtufeJson.metadata.fetched_at);
  }
  const valid = candidates.filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  if (valid.length > 0) {
    return valid[valid.length - 1];
  }
  // Fallback to latest observation date found in pricesJson
  let latestObsDate = '';
  const categories = pricesJson.categories as Record<
    string,
    { items?: Array<{ observations?: Array<{ date: string }> }> }
  >;
  for (const cat of Object.values(categories)) {
    for (const item of cat.items ?? []) {
      for (const obs of item.observations ?? []) {
        if (typeof obs.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(obs.date) && obs.date > latestObsDate) {
          latestObsDate = obs.date;
        }
      }
    }
  }
  return latestObsDate || `${detectLatestPeriod()}-01`;
}

const INTERNAL_PERIODS: string[] = (() => {
  const latest = detectLatestPeriod();
  const [endYear, endMonth] = latest.split('-').map((n) => parseInt(n, 10));
  const list: string[] = [];
  for (let year = INTERNAL_START_YEAR; year <= endYear; year++) {
    const maxM = year === endYear ? endMonth : 12;
    for (let month = 1; month <= maxM; month++) {
      list.push(`${year}-${String(month).padStart(2, '0')}`);
    }
  }
  return list;
})();

export const DISPLAY_PERIODS: string[] = INTERNAL_PERIODS.filter((p) => p >= DISPLAY_START_PERIOD);
/** Public periods array restricted to the 2025-01+ display window */
export const PERIODS: string[] = DISPLAY_PERIODS;

const LATEST_PERIOD = DISPLAY_PERIODS[DISPLAY_PERIODS.length - 1];
const PREV_YEAR_PERIOD =
  INTERNAL_PERIODS.length >= 13
    ? INTERNAL_PERIODS[INTERNAL_PERIODS.length - 13]
    : DISPLAY_START_PERIOD;
const LAST_DATA_UPDATED = detectLastDataUpdated();

const webtufeMap = new Map(webtufeJson.webtufe_monthly.map((row) => [row.period, row]));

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

type SurveyWeightsPayload = {
  status?: string;
  response_count?: number;
  min_responses?: number;
  weights?: Record<string, number> | null;
};

function resolveStudentWeights(): {
  weights: Record<GroupId, number>;
  weightSource: WeightSourceMeta;
} {
  const payload = surveyWeightsJson as SurveyWeightsPayload;
  const responseCount =
    typeof payload.response_count === 'number' && Number.isFinite(payload.response_count)
      ? payload.response_count
      : 0;
  const minResponses =
    typeof payload.min_responses === 'number' && payload.min_responses > 0
      ? payload.min_responses
      : 50;

  if (payload.status === 'active' && payload.weights && typeof payload.weights === 'object') {
    const mapped = {} as Partial<Record<GroupId, number>>;
    for (const [key, val] of Object.entries(payload.weights)) {
      const gid = COICOP_KEY_TO_GROUP_ID[key];
      if (gid && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
        mapped[gid] = val;
      }
    }
    const allNinePresent = ALL_GROUP_IDS.every((gid) => typeof mapped[gid] === 'number');
    const mappedSum = allNinePresent ? ALL_GROUP_IDS.reduce((acc, gid) => acc + (mapped[gid] as number), 0) : 0;
    const allNineValid = allNinePresent && mappedSum > 0;
    if (allNineValid) {
      const normalized = normalizeWeightsTo100(mapped as Record<GroupId, number>);
      return {
        weights: normalized,
        weightSource: {
          status: 'active',
          responseCount,
          minResponses,
          isProxy: false,
          shortLabel: 'Hacettepe Öğrenci Anketi',
          detailLabel: `Hacettepe Öğrenci Harcama Anketi (n = ${responseCount} yanıt, aktif ağırlık seti)`,
        },
      };
    }
  }

  return {
    weights: normalizeWeightsTo100(CALIBRATION_WEIGHT_BY_GROUP),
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

const RESOLVED_STUDENT_WEIGHTS = resolveStudentWeights();

// Official TÜİK December YoY reference rates for 2023 & 2024 used strictly in internal
// back-chaining prior to Web TÜFE's public Feb 2025 series start (to compute 2025 YoY).
// Returned index is strictly rebased to DISPLAY_START_PERIOD (2025-01 = 100.0).
function buildWebTufeGroupIndex(
  field: 'food_wt_mom' | 'apparel_wt_mom' | 'comms_wt_mom' | 'alctob_wt_mom',
  tuik2023YoY: number,
  tuik2024YoY: number,
  jan2025BridgeMoM: number
): Record<string, number> {
  const m2023 = Math.pow(1 + tuik2023YoY / 100, 1 / 12) - 1;
  const m2024 = Math.pow(1 + tuik2024YoY / 100, 1 / 12) - 1;
  const rawIdx: Record<string, number> = {};
  let current = 100;

  for (let i = 0; i < INTERNAL_PERIODS.length; i++) {
    const p = INTERNAL_PERIODS[i];
    if (i === 0) {
      rawIdx[p] = 100;
      continue;
    }
    const wt = webtufeMap.get(p);
    const val = wt?.[field];
    if (val !== null && val !== undefined) {
      current = current * (1 + val / 100);
    } else if (p === DISPLAY_START_PERIOD) {
      current = current * (1 + jan2025BridgeMoM);
    } else if (p.startsWith('2023-')) {
      current = current * (1 + m2023);
    } else if (p.startsWith('2024-')) {
      current = current * (1 + m2024);
    }
    rawIdx[p] = current;
  }

  const base2025 = rawIdx[DISPLAY_START_PERIOD] || 100;
  const rebased: Record<string, number> = {};
  for (const p of INTERNAL_PERIODS) {
    rebased[p] = (rawIdx[p] / base2025) * 100;
  }
  return rebased;
}

export const LATEST_WEB_TUFE_FOOD_SUBGROUPS: WebTufeSubgroup[] =
  (
    webtufeJson as {
      webtufe_food_subgroups_latest?: WebTufeSubgroup[];
      webtufe_food_subgroups_dec_2026?: WebTufeSubgroup[];
    }
  ).webtufe_food_subgroups_latest ??
  webtufeJson.webtufe_food_subgroups_dec_2026 ??
  [];
/** @deprecated Use report.latestFoodSubgroups or LATEST_WEB_TUFE_FOOD_SUBGROUPS */
export const WEB_TUFE_FOOD_SUBGROUPS_DEC_2026 = LATEST_WEB_TUFE_FOOD_SUBGROUPS;
export const EXCLUDED_TUIK_GROUPS = webtufeJson.tuik_2026_weights.excluded_groups;
export const COVERED_TUIK_WEIGHT_TOTAL = webtufeJson.tuik_2026_weights.covered_total;

const WEB_TUFE_CHAINS: WebTufeChainIndices = {
  food: buildWebTufeGroupIndex('food_wt_mom', 72.0, 43.6, 0.0386),
  apparel: buildWebTufeGroupIndex('apparel_wt_mom', 40.74, 32.32, -0.02),
  comms: buildWebTufeGroupIndex('comms_wt_mom', 51.02, 34.08, 0.025),
  alctob: buildWebTufeGroupIndex('alctob_wt_mom', 71.26, 39.28, 0.02),
};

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

export const FOOD_OVERLAP_WEIGHT_SHARE: number = (() => {
  const totalFoodWeight = webtufeJson.tuik_2026_weights.gida_alkolsuz || 24.44;
  const overlapWeight = LATEST_WEB_TUFE_FOOD_SUBGROUPS.filter((sg) =>
    FOOD_OVERLAP_SUBGROUP_NAMES.has(sg.name)
  ).reduce((sum, sg) => sum + (Number.isFinite(sg.weight) ? sg.weight : 0), 0);
  const share = overlapWeight > 0 ? overlapWeight / totalFoodWeight : 3.49 / 24.44;
  return Number(Math.max(0.05, Math.min(0.4, share)).toFixed(6));
})();

// Web TÜFE & TÜİK headline benchmark indices normalized to 2025-01 = 100
function buildBenchmarkIndices(): {
  wt2025: Record<string, number | null>;
  tuik2025: Record<string, number | null>;
} {
  const wt2025: Record<string, number | null> = {};
  const tuik2025: Record<string, number | null> = {};
  let wtVal = 100;
  let tuikVal = 100;

  for (const p of DISPLAY_PERIODS) {
    if (p === DISPLAY_START_PERIOD) {
      wt2025[p] = 100;
      tuik2025[p] = 100;
      continue;
    }
    const row = webtufeMap.get(p);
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

const BENCHMARKS = buildBenchmarkIndices();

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
  internalMonthlyIndex: Record<string, number>;
  internalMonthlyPrice: Record<string, number>;
}

export interface ChainLinkedGroupResult {
  indexByPeriod: Record<string, number>;
  chainLinkYears: number[];
  activeBasketCountsByYear: Record<number, number>;
  /** Exact intra-group item weights active in the latest evaluated period */
  latestActiveWeights: Record<string, number>;
}

/**
 * Computes a group monthly Laspeyres index with annual December chain-linking
 * starting in `firstChainYear` (default: 2027).
 *
 * - For years < firstChainYear (2023–2026): fixed-base Laspeyres over core `inIndex`
 *   items anchored at 2025-01 = 100 (preserving exact historical continuity).
 * - For each year Y >= firstChainYear: active basket includes core items PLUS any
 *   newly tracked series with `chainFromPeriod <= Y-01`, `chainWeight > 0`, and a
 *   positive link-month price at `(Y-1)-12`. Each period in year Y is chained onto
 *   `index[(Y-1)-12]` using relative price movements from `(Y-1)-12`, guaranteeing
 *   zero base discontinuity when new series enter the basket.
 */
export function computeChainLinkedGroupIndex(
  periods: string[],
  items: ChainLinkItemInput[],
  firstChainYear: number = FIRST_CHAIN_LINK_YEAR
): ChainLinkedGroupResult {
  const coreItems = items.filter((it) => it.inIndex && it.intraGroupWeight > 0);
  const coreWeightSum = coreItems.reduce((sum, it) => sum + it.intraGroupWeight, 0);

  const indexByPeriod: Record<string, number> = {};
  const chainLinkYears: number[] = [];
  const activeBasketCountsByYear: Record<number, number> = {};
  const coreWeightsMap: Record<string, number> = {};
  for (const it of coreItems) {
    coreWeightsMap[it.id] = it.intraGroupWeight;
  }
  let latestActiveWeights: Record<string, number> = { ...coreWeightsMap };

  if (coreItems.length === 0 || coreWeightSum <= 0) {
    for (const p of periods) indexByPeriod[p] = 100;
    return { indexByPeriod, chainLinkYears, activeBasketCountsByYear, latestActiveWeights: {} };
  }

  // Group periods by calendar year in chronological order
  const periodsByYear = new Map<number, string[]>();
  for (const p of periods) {
    const year = Number.parseInt(p.slice(0, 4), 10);
    const list = periodsByYear.get(year) ?? [];
    list.push(p);
    periodsByYear.set(year, list);
  }

  const getCoreFixedIndex = (p: string): number => {
    let weightedSum = 0;
    for (const it of coreItems) {
      weightedSum += (it.intraGroupWeight / coreWeightSum) * (it.internalMonthlyIndex[p] ?? 100);
    }
    return weightedSum;
  };

  let hasChained = false;

  for (const [year, yearPeriods] of [...periodsByYear.entries()].sort((a, b) => a[0] - b[0])) {
    if (year < firstChainYear) {
      activeBasketCountsByYear[year] = coreItems.length;
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        indexByPeriod[p] = getCoreFixedIndex(p);
      }
      continue;
    }

    const linkPeriod = `${year - 1}-12`;
    const linkGroupIdx = indexByPeriod[linkPeriod];
    if (typeof linkGroupIdx !== 'number' || !Number.isFinite(linkGroupIdx) || linkGroupIdx <= 0) {
      activeBasketCountsByYear[year] = coreItems.length;
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        indexByPeriod[p] = getCoreFixedIndex(p);
      }
      continue;
    }

    const yearStartPeriod = `${year}-01`;
    const basket: Array<{
      id: string;
      isCore: boolean;
      weight: number;
      linkVal: number;
      usePrice: boolean;
      item: ChainLinkItemInput;
    }> = [];

    for (const it of coreItems) {
      const priceLink = it.internalMonthlyPrice[linkPeriod];
      const idxLink = it.internalMonthlyIndex[linkPeriod];
      if (typeof priceLink === 'number' && Number.isFinite(priceLink) && priceLink > 0) {
        basket.push({
          id: it.id,
          isCore: true,
          weight: it.intraGroupWeight,
          linkVal: priceLink,
          usePrice: true,
          item: it,
        });
      } else if (typeof idxLink === 'number' && Number.isFinite(idxLink) && idxLink > 0) {
        basket.push({
          id: it.id,
          isCore: true,
          weight: it.intraGroupWeight,
          linkVal: idxLink,
          usePrice: false,
          item: it,
        });
      }
    }

    let admittedNewCount = 0;
    for (const it of items) {
      if (it.inIndex) continue;
      if (!it.chainWeight || it.chainWeight <= 0) continue;
      if (!it.chainFromPeriod || it.chainFromPeriod > yearStartPeriod) continue;
      const priceLink = it.internalMonthlyPrice[linkPeriod];
      if (typeof priceLink !== 'number' || !Number.isFinite(priceLink) || priceLink <= 0) continue;
      basket.push({
        id: it.id,
        isCore: false,
        weight: it.chainWeight,
        linkVal: priceLink,
        usePrice: true,
        item: it,
      });
      admittedNewCount += 1;
    }

    // Preserve pure fixed-base Laspeyres for groups that have never admitted chained items
    if (admittedNewCount === 0 && !hasChained) {
      activeBasketCountsByYear[year] = coreItems.length;
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        indexByPeriod[p] = getCoreFixedIndex(p);
      }
      continue;
    }

    const totalBasketWeight = basket.reduce((sum, b) => sum + b.weight, 0);
    if (totalBasketWeight <= 0) {
      activeBasketCountsByYear[year] = coreItems.length;
      latestActiveWeights = { ...coreWeightsMap };
      for (const p of yearPeriods) {
        indexByPeriod[p] = getCoreFixedIndex(p);
      }
      continue;
    }

    hasChained = true;
    chainLinkYears.push(year);
    activeBasketCountsByYear[year] = basket.length;
    latestActiveWeights = Object.fromEntries(basket.map((b) => [b.id, b.weight]));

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

  return { indexByPeriod, chainLinkYears, activeBasketCountsByYear, latestActiveWeights };
}

/**
 * Computes full internal monthly price & index series (2023-01..latest, anchored at 2025-01 = 100)
 * and slices the public display representation to period >= 2025-01.
 */
function buildInternalItemSeries(
  observations: PriceObservation[],
  mode: TrackedItem['seriesMode'],
  chains: WebTufeChainIndices = WEB_TUFE_CHAINS
): {
  internalPrice: Record<string, number>;
  internalIndex: Record<string, number>;
} {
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
    for (const p of INTERNAL_PERIODS) {
      internalIndex[p] = wtChain[p];
      internalPrice[p] = wtChain[p];
    }
    return { internalPrice, internalIndex };
  }

  if (observations.length === 0) {
    return { internalPrice, internalIndex };
  }

  if (mode === 'snapshot_only') {
    const firstObsPeriod = observations[0].date.slice(0, 7);
    const startPeriod =
      firstObsPeriod >= DISPLAY_START_PERIOD ? firstObsPeriod : DISPLAY_START_PERIOD;
    const basePrice = observations[0].price;
    for (const p of INTERNAL_PERIODS) {
      if (p < startPeriod) continue;
      let active: PriceObservation | null = null;
      for (const obs of observations) {
        if (obs.date.slice(0, 7) <= p) {
          active = obs;
        }
      }
      if (active) {
        internalPrice[p] = active.price;
        internalIndex[p] = basePrice > 0 ? (active.price / basePrice) * 100 : 100;
      }
    }
    if (Object.keys(internalPrice).length === 0) {
      const latest = observations[observations.length - 1];
      internalPrice[LATEST_PERIOD] = latest.price;
      internalIndex[LATEST_PERIOD] = 100;
    }
    return { internalPrice, internalIndex };
  }

  if (mode === 'step') {
    for (const p of INTERNAL_PERIODS) {
      let active: PriceObservation | null = null;
      for (const obs of observations) {
        if (obs.date.slice(0, 7) <= p) {
          active = obs;
        }
      }
      internalPrice[p] = active ? active.price : observations[0].price;
    }
    const base = internalPrice[DISPLAY_START_PERIOD] || observations[0].price;
    for (const p of INTERNAL_PERIODS) {
      internalIndex[p] = (internalPrice[p] / base) * 100;
    }
    return { internalPrice, internalIndex };
  }

  // 'interpolated_chain': anchors exact observed dates and bridges gaps proportionally
  // to the Web TÜFE food chain trajectory.
  const obsPoints = observations.map((o) => ({
    period: o.date.slice(0, 7) < INTERNAL_BASE_PERIOD ? INTERNAL_BASE_PERIOD : o.date.slice(0, 7),
    price: o.price,
  }));
  const byPeriod = new Map<string, number>();
  for (const pt of obsPoints) byPeriod.set(pt.period, pt.price);

  const anchors = INTERNAL_PERIODS.filter((p) => byPeriod.has(p)).map((p) => ({
    period: p,
    idx: INTERNAL_PERIODS.indexOf(p),
    price: byPeriod.get(p)!,
  }));

  for (let i = 0; i < INTERNAL_PERIODS.length; i++) {
    const p = INTERNAL_PERIODS[i];
    if (byPeriod.has(p)) {
      internalPrice[p] = byPeriod.get(p)!;
      continue;
    }
    const prev = [...anchors].reverse().find((a) => a.idx < i);
    const next = anchors.find((a) => a.idx > i);

    if (prev && next) {
      const fPrev = WEB_TUFE_CHAINS.food[prev.period];
      const fNext = WEB_TUFE_CHAINS.food[next.period];
      const fCur = WEB_TUFE_CHAINS.food[p];
      const t =
        fNext === fPrev
          ? (i - prev.idx) / (next.idx - prev.idx)
          : (fCur - fPrev) / (fNext - fPrev);
      internalPrice[p] = prev.price + (next.price - prev.price) * Math.max(0, Math.min(1, t));
    } else if (!prev && next) {
      const ratio = WEB_TUFE_CHAINS.food[p] / WEB_TUFE_CHAINS.food[next.period];
      internalPrice[p] = next.price * ratio;
    } else if (prev && !next) {
      const ratio = WEB_TUFE_CHAINS.food[p] / WEB_TUFE_CHAINS.food[prev.period];
      internalPrice[p] = prev.price * ratio;
    }
  }

  const base = internalPrice[DISPLAY_START_PERIOD] || anchors[0].price;
  for (const p of INTERNAL_PERIODS) {
    internalIndex[p] = (internalPrice[p] / base) * 100;
  }
  return { internalPrice, internalIndex };
}

function buildDisplayItemSeries(
  def: ItemDefinition,
  internalPrice: Record<string, number>,
  internalIndex: Record<string, number>,
  displayObservations: PriceObservation[]
): ItemSeriesPoint[] {
  if (def.inIndex) {
    return DISPLAY_PERIODS.map((p) => ({
      period: p,
      label: formatPeriodShort(p),
      price: Number((internalPrice[p] ?? 0).toFixed(2)),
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
  const slicePeriods = DISPLAY_PERIODS.filter((p) => p >= startPeriod);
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
  chains: WebTufeChainIndices = WEB_TUFE_CHAINS
): InternalItemRecord {
  const { internalPrice, internalIndex } = buildInternalItemSeries(
    def.observations,
    def.seriesMode,
    chains
  );
  const latestObs = def.observations[def.observations.length - 1];
  const isWtChain = def.seriesMode.startsWith('webtufe_');
  const displayObservations = def.observations.filter(
    (o) => o.date.slice(0, 7) >= DISPLAY_START_PERIOD
  );

  // Public display-window maps (period >= 2025-01, 2025-01 = 100)
  const monthlyPrice: Record<string, number> = {};
  const monthlyIndex: Record<string, number> = {};
  for (const p of DISPLAY_PERIODS) {
    if (internalPrice[p] !== undefined) monthlyPrice[p] = internalPrice[p];
    if (internalIndex[p] !== undefined) monthlyIndex[p] = internalIndex[p];
  }

  const series = buildDisplayItemSeries(def, internalPrice, internalIndex, displayObservations);

  const latestPrice = isWtChain
    ? Number((internalIndex[LATEST_PERIOD] ?? 100).toFixed(1))
    : latestObs?.price ?? 0;

  let yoyChange: number | null = null;
  let cumulativeChange: number | null = null;
  let threeYearChange: number | null = null;
  let totalChange: number | null = null;

  if ((def.inIndex || Boolean(def.chainFromPeriod)) && internalIndex[LATEST_PERIOD] && internalIndex[PREV_YEAR_PERIOD]) {
    yoyChange = ((internalIndex[LATEST_PERIOD] / internalIndex[PREV_YEAR_PERIOD]) - 1) * 100;
  }
  if (def.inIndex && internalIndex[LATEST_PERIOD] !== undefined) {
    cumulativeChange = Number((internalIndex[LATEST_PERIOD] - 100).toFixed(2));
  } else if (series.length >= 2 && series[0].price > 0) {
    cumulativeChange = Number(
      (((series[series.length - 1].price / series[0].price) - 1) * 100).toFixed(2)
    );
  }
  if (def.inIndex && internalIndex[LATEST_PERIOD] && internalIndex['2023-12']) {
    threeYearChange = ((internalIndex[LATEST_PERIOD] / internalIndex['2023-12']) - 1) * 100;
  }
  if (def.observations.length >= 2) {
    const first = def.observations[0].price;
    const last = def.observations[def.observations.length - 1].price;
    if (first > 0) totalChange = ((last / first) - 1) * 100;
  } else if (isWtChain && internalIndex[LATEST_PERIOD] !== undefined) {
    totalChange = internalIndex[LATEST_PERIOD] - 100;
  }

  return {
    internalMonthlyIndex: internalIndex,
    internalMonthlyPrice: internalPrice,
    item: {
      ...def,
      rawObservations: def.observations,
      displayObservations,
      series,
      monthlyIndex,
      monthlyPrice,
      latestPrice,
      latestDate: latestObs ? latestObs.date : LAST_DATA_UPDATED,
      yoyChange,
      cumulativeChange,
      threeYearChange,
      totalChange,
    },
  };
}

const RAW_TUIK_BY_GROUP: Record<GroupId, number> = {
  gida: webtufeJson.tuik_2026_weights.gida_alkolsuz,
  ulastirma: webtufeJson.tuik_2026_weights.ulastirma,
  barinma: webtufeJson.tuik_2026_weights.konut,
  yemekhane_kafe: webtufeJson.tuik_2026_weights.lokanta_konaklama,
  giyim: webtufeJson.tuik_2026_weights.giyim_ayakkabi,
  spor_kultur: webtufeJson.tuik_2026_weights.eglence_spor_kultur,
  bilgi_iletisim: webtufeJson.tuik_2026_weights.bilgi_iletisim,
  alkol_tutun: webtufeJson.tuik_2026_weights.alkol_tutun,
  egitim_kampus: webtufeJson.tuik_2026_weights.egitim,
};

const NORMALIZED_TUIK_BY_GROUP = normalizeWeightsTo100(RAW_TUIK_BY_GROUP);

const GROUP_CONFIG: Array<{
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
}> = [
  {
    id: 'gida',
    code: '01',
    name: 'Gıda ve Alkolsüz İçecekler',
    shortName: 'Gıda & Market',
    tuikGroupName: 'Gıda ve alkolsüz içecekler',
    color: '#B497FF',
    description:
      'Beytepe kampüs içi ŞOK Market temel ürün gözlemleri (%40) ile ŞOK ürünlerinin örtüşen 5 alt grubu arındırılmış tamamlayıcı Web TÜFE Gıda zinciri (%60).',
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.gida,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.gida,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.gida,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.ulastirma,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.ulastirma,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.ulastirma,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.barinma,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.barinma,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.barinma,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.yemekhane_kafe,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.yemekhane_kafe,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.yemekhane_kafe,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.giyim,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.giyim,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.giyim,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.spor_kultur,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.spor_kultur,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.spor_kultur,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.bilgi_iletisim,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.bilgi_iletisim,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.bilgi_iletisim,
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
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.alkol_tutun,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.alkol_tutun,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.alkol_tutun,
  },
  {
    id: 'egitim_kampus',
    code: '09',
    name: 'Eğitim ve Kampüs Hizmetleri',
    shortName: 'Eğitim',
    tuikGroupName: 'Eğitim hizmetleri',
    color: '#A19A96',
    description:
      'Aktif üniversite öğrencilerini kapsayan ÖSYM ALES, YDS ve KPSS Lisans ücretleri (%80), Resmî Gazete uzatmalı katkı payı ve Hacettepe SBE tezsiz YL tarifeleri (%20); OfisGross kırtasiye 2027 zincirine hazırdır (YKS sepet dışıdır).',
    tuik2026OriginalWeight: RAW_TUIK_BY_GROUP.egitim_kampus,
    tuik2026NormalizedWeight: NORMALIZED_TUIK_BY_GROUP.egitim_kampus,
    studentBudgetWeight: RESOLVED_STUDENT_WEIGHTS.weights.egitim_kampus,
  },
];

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
 * Raw `WEB_TUFE_CHAINS.food` remains untouched for `interpolated_chain` gap-bridging to
 * avoid circularity.
 */
function buildComplementaryFoodChain(rawDefs: ItemDefinition[]): Record<string, number> {
  const sokCoreDefs = rawDefs.filter(
    (d) => d.groupId === 'gida' && d.inIndex && d.seriesMode !== 'webtufe_food_chain'
  );
  const sokWeightTotal = sokCoreDefs.reduce((s, d) => s + d.intraGroupWeight, 0);
  if (sokCoreDefs.length === 0 || sokWeightTotal <= 0) {
    return WEB_TUFE_CHAINS.food;
  }

  const sokSeries = sokCoreDefs.map((d) => ({
    weight: d.intraGroupWeight / sokWeightTotal,
    index: buildInternalItemSeries(d.observations, d.seriesMode, WEB_TUFE_CHAINS).internalIndex,
  }));

  const sokCoreIdx: Record<string, number> = {};
  for (const p of INTERNAL_PERIODS) {
    sokCoreIdx[p] = sokSeries.reduce((sum, s) => sum + s.weight * (s.index[p] ?? 100), 0);
  }

  const overlapShare = FOOD_OVERLAP_WEIGHT_SHARE;
  const rawComp: Record<string, number> = {};
  let level = 100;

  for (let i = 0; i < INTERNAL_PERIODS.length; i++) {
    const p = INTERNAL_PERIODS[i];
    if (i === 0) {
      rawComp[p] = 100;
      continue;
    }
    const prevP = INTERNAL_PERIODS[i - 1];
    const wtMom = WEB_TUFE_CHAINS.food[p] / WEB_TUFE_CHAINS.food[prevP] - 1;
    const sokMom = sokCoreIdx[p] / sokCoreIdx[prevP] - 1;
    const residualMom = (wtMom - overlapShare * sokMom) / (1 - overlapShare);
    const safeMom = Math.max(-0.25, Math.min(0.35, residualMom));
    level *= 1 + safeMom;
    rawComp[p] = level;
  }

  const base2025 = rawComp[DISPLAY_START_PERIOD] || 100;
  const rebased: Record<string, number> = {};
  for (const p of INTERNAL_PERIODS) {
    rebased[p] = (rawComp[p] / base2025) * 100;
  }
  return rebased;
}

const RESOLVED_WEB_TUFE_CHAINS: WebTufeChainIndices = (() => {
  const preliminaryDefs = buildAllItemDefinitions(WEB_TUFE_CHAINS);
  return {
    ...WEB_TUFE_CHAINS,
    foodComplementary: buildComplementaryFoodChain(preliminaryDefs),
  };
})();

const ALL_RECORDS_CACHE: InternalItemRecord[] = buildAllItemDefinitions(
  RESOLVED_WEB_TUFE_CHAINS
).map((def) => hydrateItem(def, RESOLVED_WEB_TUFE_CHAINS));
const VISIBLE_RECORDS_CACHE: InternalItemRecord[] = ALL_RECORDS_CACHE.filter((rec) =>
  isVisibleSeries(rec.item)
);

function buildGroupSubgroups(params: {
  groupId: GroupId;
  groupRecords: InternalItemRecord[];
  activeWeights: Record<string, number>;
  groupWeight: number;
  weightTotal: number;
  groupYoYContrib: number | null;
  prevYearHeadlineIndex: number | null;
}): ExpenditureSubgroup[] {
  const {
    groupId,
    groupRecords,
    activeWeights,
    groupWeight,
    weightTotal,
    groupYoYContrib,
    prevYearHeadlineIndex,
  } = params;

  if (groupId === 'giyim') {
    const wtApparel = buildWebTufeApparelSubgroups(groupWeight, groupYoYContrib);
    if (wtApparel.length > 0) return wtApparel;
  }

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
      return { spec, subRecords, rawActiveWeight };
    })
    .filter((entry) => entry.rawActiveWeight > 0 && entry.subRecords.length > 0);

  if (rawEntries.length === 0) return [];

  const totalRawWeight = rawEntries.reduce((sum, e) => sum + e.rawActiveWeight, 0);
  const normalizedIntra = normalizeSubgroupWeightsTo100(rawEntries.map((e) => e.rawActiveWeight));

  return rawEntries.map((entry, idx) => {
    const chainResult = computeChainLinkedGroupIndex(
      INTERNAL_PERIODS,
      entry.subRecords.map((rec) => ({
        id: rec.item.id,
        inIndex: rec.item.inIndex,
        intraGroupWeight: rec.item.intraGroupWeight,
        chainFromPeriod: rec.item.chainFromPeriod,
        chainWeight: rec.item.chainWeight,
        internalMonthlyIndex: rec.internalMonthlyIndex,
        internalMonthlyPrice: rec.internalMonthlyPrice,
      }))
    );

    const fullIdx = chainResult.indexByPeriod;
    const fullMoM: Record<string, number | null> = {};
    const fullYoY: Record<string, number | null> = {};

    for (let t = 0; t < INTERNAL_PERIODS.length; t++) {
      const p = INTERNAL_PERIODS[t];
      if (t > 0) {
        const prevP = INTERNAL_PERIODS[t - 1];
        fullMoM[p] = ((fullIdx[p] / fullIdx[prevP]) - 1) * 100;
      } else {
        fullMoM[p] = null;
      }
      if (t >= 12) {
        const prevY = INTERNAL_PERIODS[t - 12];
        fullYoY[p] = ((fullIdx[p] / fullIdx[prevY]) - 1) * 100;
      } else {
        fullYoY[p] = null;
      }
    }

    const series: SubgroupSeriesPoint[] = DISPLAY_PERIODS.map((p) => ({
      period: p,
      label: formatPeriodShort(p),
      index: Number(fullIdx[p].toFixed(2)),
      mom: fullMoM[p] !== null ? Number(fullMoM[p]!.toFixed(2)) : null,
      yoy: fullYoY[p] !== null ? Number(fullYoY[p]!.toFixed(2)) : null,
    }));

    const latestIndex = Number(fullIdx[LATEST_PERIOD].toFixed(2));
    const cumulativeChange = Number((latestIndex - 100).toFixed(2));
    const intraGroupWeight = normalizedIntra[idx];
    const headlineWeight = Number(((groupWeight * intraGroupWeight) / 100).toFixed(2));

    let headlineYoYContrib: number | null = null;
    if (
      prevYearHeadlineIndex !== null &&
      prevYearHeadlineIndex > 0 &&
      fullIdx[PREV_YEAR_PERIOD] !== undefined
    ) {
      const exactWeightShare =
        (groupWeight / weightTotal) * (entry.rawActiveWeight / totalRawWeight);
      headlineYoYContrib = Number(
        (
          ((exactWeightShare * (fullIdx[LATEST_PERIOD] - fullIdx[PREV_YEAR_PERIOD])) /
            prevYearHeadlineIndex) *
          100
        ).toFixed(2)
      );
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
      basePeriod: DISPLAY_START_PERIOD,
      series,
      latestIndex,
      cumulativeChange,
      latestMoM: fullMoM[LATEST_PERIOD] !== null ? Number(fullMoM[LATEST_PERIOD]!.toFixed(2)) : null,
      latestYoY: fullYoY[LATEST_PERIOD] !== null ? Number(fullYoY[LATEST_PERIOD]!.toFixed(2)) : null,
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
  activeWeightsByGroup: Record<GroupId, Record<string, number>>
): DataQualityMetrics {
  let directRaw = 0;
  let interpolatedRaw = 0;
  let proxyRaw = 0;
  let communityRaw = 0;
  let sparseItemsCount = 0;
  let staleItemsCount = 0;
  let staleWeightRaw = 0;
  const staleItemIds: string[] = [];
  const totalDisplayMonths = Math.max(1, DISPLAY_PERIODS.length);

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
          ? monthsBetweenPeriods(lastObsPeriod, LATEST_PERIOD)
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
    ? `Kampüs Yemekhane alt grubu son 12 ayda ${formatPct(yemekhaneSub.latestYoY, 1)}, 2025=100 bazında ${formatPct(yemekhaneSub.cumulativeChange, 1, true)} yükseldi.`
    : `Yemekhane & Kafe grubu 2025=100 bazında ${formatNumber(diningGroup.latestIndex, 1)} düzeyinde.`;

  const transportTitle =
    egoSub && dolmusSub
      ? `EGO Toplu Taşıma alt grubu yıllık ${formatPct(egoSub.latestYoY, 1)}, Minibüs & Dolmuş alt grubu ${formatPct(dolmusSub.latestYoY, 1)} arttı.`
      : `Ulaştırma grubu 2025=100 bazında ${formatNumber(transportGroup.latestIndex, 1)} düzeyinde.`;

  const housingTitle =
    yurtSub && kiraSub && enerjiSub
      ? `Üniversite Yurtları yıllık ${formatPct(yurtSub.latestYoY, 1)}, Kiralık Konut ${formatPct(kiraSub.latestYoY, 1)}, Enerji & Su ${formatPct(enerjiSub.latestYoY, 1)} değişti.`
      : `Konut & Barınma grubu 2025=100 bazında ${formatNumber(housingGroup.latestIndex, 1)} düzeyinde.`;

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
      detail: `Grup yıllık ${formatPct(diningGroup.latestYoY, 1)} · 2025=100 kümülatif ${formatPct(diningGroup.cumulativeChange, 1, true)}`,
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
      detail: `Grup yıllık ${formatPct(transportGroup.latestYoY, 1)} · 2025=100 kümülatif ${formatPct(transportGroup.cumulativeChange, 1, true)}`,
    },
    {
      id: 'barinma',
      groupId: 'barinma',
      subgroupId: yurtSub?.id,
      kicker: 'Konut & Barınma',
      title: housingTitle,
      metric: `${formatPct(housingGroup.latestYoY, 1, true)} grup YoY`,
      detail: `2025=100 kümülatif ${formatPct(housingGroup.cumulativeChange, 1, true)} · Endeks ${formatNumber(housingGroup.latestIndex, 1)}`,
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
      detail: `Grup yıllık ${formatPct(foodGroup.latestYoY, 1)} · 2025=100 kümülatif ${formatPct(foodGroup.cumulativeChange, 1, true)}`,
    },
  ];
}

export function computeIndexReport(weightProfile: WeightProfileId = 'student_budget'): IndexReport {
  const internalGroupIndices = {} as Record<GroupId, Record<string, number>>;
  const internalGroupMoM = {} as Record<GroupId, Record<string, number | null>>;
  const internalGroupYoY = {} as Record<GroupId, Record<string, number | null>>;
  const chainLinkYearSet = new Set<number>();
  const activeWeightsByGroup = {} as Record<GroupId, Record<string, number>>;
  const recordsByGroup = {} as Record<GroupId, InternalItemRecord[]>;

  const groups: ExpenditureGroup[] = GROUP_CONFIG.map((cfg) => {
    const records = VISIBLE_RECORDS_CACHE.filter((rec) => rec.item.groupId === cfg.id);
    recordsByGroup[cfg.id] = records;
    const items = records.map((rec) => rec.item);

    const chainResult = computeChainLinkedGroupIndex(
      INTERNAL_PERIODS,
      records.map((rec) => ({
        id: rec.item.id,
        inIndex: rec.item.inIndex,
        intraGroupWeight: rec.item.intraGroupWeight,
        chainFromPeriod: rec.item.chainFromPeriod,
        chainWeight: rec.item.chainWeight,
        internalMonthlyIndex: rec.internalMonthlyIndex,
        internalMonthlyPrice: rec.internalMonthlyPrice,
      }))
    );
    for (const yr of chainResult.chainLinkYears) {
      chainLinkYearSet.add(yr);
    }
    activeWeightsByGroup[cfg.id] = chainResult.latestActiveWeights;

    const fullIdx = chainResult.indexByPeriod;
    const fullMoM: Record<string, number | null> = {};
    const fullYoY: Record<string, number | null> = {};

    for (let t = 0; t < INTERNAL_PERIODS.length; t++) {
      const p = INTERNAL_PERIODS[t];
      if (t > 0) {
        const prevP = INTERNAL_PERIODS[t - 1];
        fullMoM[p] = ((fullIdx[p] / fullIdx[prevP]) - 1) * 100;
      } else {
        fullMoM[p] = null;
      }

      if (t >= 12) {
        const prevY = INTERNAL_PERIODS[t - 12];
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
    const series: GroupSeriesPoint[] = DISPLAY_PERIODS.map((p) => {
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

    const latestIndex = Number(fullIdx[LATEST_PERIOD].toFixed(2));
    const cumulativeChange = Number((latestIndex - 100).toFixed(2));
    const threeYearChange = fullIdx['2023-12']
      ? ((fullIdx[LATEST_PERIOD] / fullIdx['2023-12']) - 1) * 100
      : cumulativeChange;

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
      latestMoM: fullMoM[LATEST_PERIOD],
      latestYoY: fullYoY[LATEST_PERIOD],
      threeYearChange,
    };
  });

  const getGroupWeight = (g: ExpenditureGroup): number =>
    weightProfile === 'tuik_2026' ? g.tuik2026NormalizedWeight : g.studentBudgetWeight;

  const weightTotal = groups.reduce((acc, g) => acc + getGroupWeight(g), 0);

  // Build Headline index over INTERNAL_PERIODS anchored strictly at 2025-01 = 100.0
  const internalHeadlineIndex: Record<string, number> = {};
  for (const p of INTERNAL_PERIODS) {
    let sum = 0;
    for (const g of groups) {
      sum += (getGroupWeight(g) / weightTotal) * internalGroupIndices[g.id][p];
    }
    internalHeadlineIndex[p] = sum;
  }

  // Export ONLY display-window periods (period >= 2025-01, 2025-01 = 100.0)
  const headlineSeries: HeadlinePoint[] = DISPLAY_PERIODS.map((p) => {
    const internalT = INTERNAL_PERIODS.indexOf(p);
    const idxVal = internalHeadlineIndex[p];
    const roundedIdx = Number(idxVal.toFixed(2));
    const mom =
      internalT > 0
        ? ((idxVal / internalHeadlineIndex[INTERNAL_PERIODS[internalT - 1]]) - 1) * 100
        : null;
    const yoy =
      internalT >= 12
        ? ((idxVal / internalHeadlineIndex[INTERNAL_PERIODS[internalT - 12]]) - 1) * 100
        : null;

    const groupIndices = {} as Record<GroupId, number>;
    const groupYoY = {} as Record<GroupId, number | null>;
    const groupMoM = {} as Record<GroupId, number | null>;
    const groupYoYContrib = {} as Record<GroupId, number | null>;

    for (const g of groups) {
      groupIndices[g.id] = Number(internalGroupIndices[g.id][p].toFixed(2));
      groupYoY[g.id] = internalGroupYoY[g.id][p];
      groupMoM[g.id] = internalGroupMoM[g.id][p];

      if (internalT >= 12) {
        const prevY = INTERNAL_PERIODS[internalT - 12];
        const w = getGroupWeight(g) / weightTotal;
        // Exact Laspeyres additive contribution to headline YoY (sums identically to headline YoY)
        groupYoYContrib[g.id] =
          ((w * (internalGroupIndices[g.id][p] - internalGroupIndices[g.id][prevY])) /
            internalHeadlineIndex[prevY]) *
          100;
      } else {
        groupYoYContrib[g.id] = null;
      }
    }

    const wtRow = webtufeMap.get(p);
    return {
      period: p,
      label: formatPeriodShort(p),
      index: roundedIdx,
      index2025: roundedIdx,
      index2023: roundedIdx,
      mom: mom !== null ? Number(mom.toFixed(2)) : null,
      yoy: yoy !== null ? Number(yoy.toFixed(2)) : null,
      groupIndices,
      groupYoY,
      groupMoM,
      groupYoYContrib,
      webtufeIndex2025:
        BENCHMARKS.wt2025[p] !== null ? Number(BENCHMARKS.wt2025[p]!.toFixed(2)) : null,
      tuikIndex2025:
        BENCHMARKS.tuik2025[p] !== null ? Number(BENCHMARKS.tuik2025[p]!.toFixed(2)) : null,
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
    INTERNAL_PERIODS.length >= 13 ? internalHeadlineIndex[PREV_YEAR_PERIOD] : null;

  // Populate COICOP / Web TÜFE-style subgroups for every main expenditure group
  for (const g of groups) {
    g.subgroups = buildGroupSubgroups({
      groupId: g.id,
      groupRecords: recordsByGroup[g.id] ?? [],
      activeWeights: activeWeightsByGroup[g.id] ?? {},
      groupWeight: getGroupWeight(g),
      weightTotal,
      groupYoYContrib: latestHeadline.groupYoYContrib[g.id] ?? null,
      prevYearHeadlineIndex,
    });
  }

  const allSubgroups = groups.flatMap((g) => g.subgroups);
  const allItems = VISIBLE_RECORDS_CACHE.map((rec) => rec.item);
  const totalObservationCount = allItems.reduce((acc, item) => acc + item.observations.length, 0);

  const latestWtRow = [...webtufeJson.webtufe_monthly]
    .filter((r) => r.wt_mom !== null && r.wt_mom !== undefined)
    .sort((a, b) => a.period.localeCompare(b.period))
    .at(-1);

  const latestWebTufePeriod = latestWtRow?.period ?? LATEST_PERIOD;
  const latestWebTufeIsPrelim = Boolean((latestWtRow as { prelim?: boolean } | undefined)?.prelim);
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
    activeWeightsByGroup
  );

  const headlineHighlights = buildHeadlineHighlights(
    groups,
    allSubgroups,
    headlineSeries.length,
    latestWebTufeFoodYoY
  );

  return {
    displayStartPeriod: DISPLAY_START_PERIOD,
    displayMonthCount: headlineSeries.length,
    periods: DISPLAY_PERIODS,
    latestPeriod: LATEST_PERIOD,
    previousYearPeriod: PREV_YEAR_PERIOD,
    lastDataUpdated: LAST_DATA_UPDATED,
    chainLinkYears: [...chainLinkYearSet].sort((a, b) => a - b),
    stagedChainSeriesCount: ALL_RECORDS_CACHE.filter(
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
    latestFoodSubgroups: LATEST_WEB_TUFE_FOOD_SUBGROUPS,
    weightProfile,
    weightSource: RESOLVED_STUDENT_WEIGHTS.weightSource,
    dataQuality,
    headlineHighlights,
    groups,
    allSubgroups,
    totalSubgroupCount: allSubgroups.length,
    allItems,
    headlineSeries,
    timeline: headlineSeries,
    latestHeadline,
    previousHeadline,
    webtufeDec2026Annual: latestWebTufeYoY ?? Number.NaN,
    webtufeDec2026Monthly: latestWebTufeMoM,
    webtufeFoodDec2026Annual: latestWebTufeFoodYoY,
    webtufeFoodDec2026Monthly: latestWebTufeFoodMoM,
    totalSeriesCount: allItems.length,
    indexedSeriesCount: allItems.filter((i) => i.inIndex).length,
    pendingBaselineCount: ALL_RECORDS_CACHE.length - VISIBLE_RECORDS_CACHE.length,
    totalObservationCount,
  };
}
