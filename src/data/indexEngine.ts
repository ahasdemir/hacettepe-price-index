import pricesJson from '../../data/prices.json';
import surveyWeightsJson from '../../data/survey/weights.json';
import webtufeJson from '../../data/webtufe_and_weights.json';
import type {
  DataQualityMetrics,
  ExpenditureGroup,
  GroupId,
  GroupSeriesPoint,
  HeadlineHighlight,
  HeadlinePoint,
  IndexReport,
  ItemSeriesPoint,
  PriceObservation,
  TrackedItem,
  WebTufeSubgroup,
  WeightProfileId,
  WeightSourceMeta,
} from '../types';
import { formatNumber, formatPct, formatPeriodShort, formatTRY } from '../utils/format';
import { CALIBRATION_WEIGHT_BY_GROUP } from './academicCalibration';
import {
  buildAllItemDefinitions,
  type ItemDefinition,
  type WebTufeChainIndices,
} from './itemRegistry';

export const DISPLAY_START_PERIOD = '2025-01' as const;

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
      shortLabel: 'Kırklareli 2021–22 Proxy',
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

const WEB_TUFE_CHAINS: WebTufeChainIndices = {
  food: buildWebTufeGroupIndex('food_wt_mom', 72.0, 43.6, 0.0386),
  apparel: buildWebTufeGroupIndex('apparel_wt_mom', 40.74, 32.32, -0.02),
  comms: buildWebTufeGroupIndex('comms_wt_mom', 51.02, 34.08, 0.025),
  alctob: buildWebTufeGroupIndex('alctob_wt_mom', 71.26, 39.28, 0.02),
};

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
}

/**
 * Computes full internal monthly price & index series (2023-01..latest, anchored at 2025-01 = 100)
 * and slices the public display representation to period >= 2025-01.
 */
function buildInternalItemSeries(
  observations: PriceObservation[],
  mode: TrackedItem['seriesMode']
): {
  internalPrice: Record<string, number>;
  internalIndex: Record<string, number>;
} {
  const internalPrice: Record<string, number> = {};
  const internalIndex: Record<string, number> = {};

  const wtChainMap: Partial<Record<TrackedItem['seriesMode'], Record<string, number>>> = {
    webtufe_food_chain: WEB_TUFE_CHAINS.food,
    webtufe_apparel_chain: WEB_TUFE_CHAINS.apparel,
    webtufe_comms_chain: WEB_TUFE_CHAINS.comms,
    webtufe_alctob_chain: WEB_TUFE_CHAINS.alctob,
  };
  const wtChain = wtChainMap[mode];
  if (wtChain) {
    for (const p of INTERNAL_PERIODS) {
      internalIndex[p] = wtChain[p];
      internalPrice[p] = Number(wtChain[p].toFixed(2));
    }
    return { internalPrice, internalIndex };
  }

  if (observations.length === 0) {
    return { internalPrice, internalIndex };
  }

  if (mode === 'snapshot_only') {
    const latest = observations[observations.length - 1];
    const p = latest.date.slice(0, 7) >= DISPLAY_START_PERIOD ? latest.date.slice(0, 7) : LATEST_PERIOD;
    internalPrice[p] = latest.price;
    internalIndex[p] = 100;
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

function hydrateItem(def: ItemDefinition): InternalItemRecord {
  const { internalPrice, internalIndex } = buildInternalItemSeries(def.observations, def.seriesMode);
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

  if (def.inIndex && internalIndex[LATEST_PERIOD] && internalIndex[PREV_YEAR_PERIOD]) {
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
      'Öncelikli olarak Beytepe kampüs içi ŞOK Market temel ürün gözlemleri; boş aylar ve taze gıda alt grupları Web TÜFE Gıda Endeksi ile tamamlanır.',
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
      'Ankara EGO aylık sınırsız öğrenci abonmanı, öğrenci/tam tek biniş, Ankara dolmuş tarifeleri ile Hacettepe araç tanıtım pulu ve Sıhhiye otopark ücretleri.',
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
      'Hacettepe Beytepe ve Sıhhiye Yurtları, Öğrenci Evleri, Konukevleri, KYK tarifeleri ile BETAM Sahibindex ve Endeksa Beytepe–Çankaya–Etimesgut kiralık konut endeksleri.',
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
      'Hacettepe Merkez Yemekhane (2021–2026 tüm zamlar), fakülte kantini çay/tost, CoffeeLAB ve Coffy BAM; takibe alınan diğer kampüs işletmeleri fiyat güncellemeleri geldikçe sepete eklenir.',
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
      'Hacettepe Atletik (Beytepe Olimpik Yüzme Havuzu ve Fitness Merkezi öğrenci, personel/emekli ve mezun paketleri, günübirlik kullanım) ve kütüphane kullanım tarifeleri.',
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
      'Öğrenci odaklı Turkcell GNÇ, Vodafone FreeZone ve Türk Telekom Selfy mobil paketleri, TurkNet tek fiyat ev/yurt interneti, BTK TKÜ ve Web TÜFE İletişim serisi.',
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
      'Philip Morris / JTI / BAT sigara, 50 cl Efes Pilsen & Tuborg Gold bira ve 70 cl Yeni Rakı resmi ÖTV zam tarihçeleri; Web TÜFE Alkol-Tütün serisi ve 4 alt grubun aylık endeksleri.',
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
      'Resmî Gazete 2022–2026 devlet üniversitesi katkı payı kararları, Hacettepe Sosyal Bilimler Enstitüsü 2023–2026 tezsiz yüksek lisans kredi tarifeleri, HÜ-TÖMER ve ÖSYM sınav ücretleri.',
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

const ALL_RECORDS_CACHE: InternalItemRecord[] = buildAllItemDefinitions(WEB_TUFE_CHAINS).map(
  hydrateItem
);
const VISIBLE_RECORDS_CACHE: InternalItemRecord[] = ALL_RECORDS_CACHE.filter((rec) =>
  isVisibleSeries(rec.item)
);

function computeDataQuality(
  groups: ExpenditureGroup[],
  getGroupWeight: (g: ExpenditureGroup) => number,
  weightTotal: number,
  isPreliminary: boolean
): DataQualityMetrics {
  let directRaw = 0;
  let proxyRaw = 0;
  let communityRaw = 0;
  let sparseItemsCount = 0;

  for (const g of groups) {
    const groupShare = (getGroupWeight(g) / weightTotal) * 100;
    const indexedItems = g.items.filter((i) => i.inIndex && i.intraGroupWeight > 0);
    const intraTotal = indexedItems.reduce((s, i) => s + i.intraGroupWeight, 0);
    if (intraTotal <= 0) continue;

    for (const item of indexedItems) {
      const headlineShare = groupShare * (item.intraGroupWeight / intraTotal);
      const isProxyChain = item.seriesMode.startsWith('webtufe_') || item.confidence === 'webtufe';
      const isCommunity =
        item.confidence === 'community_reported' || item.confidence === 'community_estimate';

      if (isProxyChain) {
        proxyRaw += headlineShare;
      } else if (isCommunity) {
        communityRaw += headlineShare;
      } else {
        directRaw += headlineShare;
      }

      if (!isProxyChain && item.displayObservations.length <= 2) {
        sparseItemsCount += 1;
      }
    }
  }

  // Round to 1 decimal while preserving exact 100.0 sum
  const proxyWeightPct = Number(proxyRaw.toFixed(1));
  const communityWeightPct = Number(communityRaw.toFixed(1));
  const directObservedWeightPct = Number((100 - proxyWeightPct - communityWeightPct).toFixed(1));

  return {
    directObservedWeightPct,
    proxyWeightPct,
    communityWeightPct,
    sparseItemsCount,
    isPreliminary,
  };
}

function buildHeadlineHighlights(
  groups: ExpenditureGroup[],
  allItems: TrackedItem[],
  displayMonthCount: number,
  latestWebTufeFoodYoY: number | null
): HeadlineHighlight[] {
  const byGroup = new Map(groups.map((g) => [g.id, g]));
  const byItem = new Map(allItems.map((i) => [i.id, i]));

  const diningGroup = byGroup.get('yemekhane_kafe')!;
  const transportGroup = byGroup.get('ulastirma')!;
  const housingGroup = byGroup.get('barinma')!;
  const foodGroup = byGroup.get('gida')!;

  const yemekhane = byItem.get('hu_yemekhane_ogun_ogrenci');
  const yemekhaneUnreserved = byItem.get('hu_yemekhane_ogun_rezervasyonsuz');
  const egoAbonman = byItem.get('ego_ogrenci_abonman');
  const dolmusOgrenci = byItem.get('dolmus_ogrenci');
  const yurt4k = byItem.get('hu_yurt_4k_standart');
  const oe2k = byItem.get('hu_beytepe_oe_2k_14m2');
  const kyk6 = byItem.get('kyk_tip_6');

  const yemekhaneJan25 = yemekhane?.monthlyPrice[DISPLAY_START_PERIOD];
  const yemekhaneTitle = yemekhane
    ? yemekhaneUnreserved
      ? `Merkez Yemekhane öğrenci öğünü ${formatTRY(yemekhaneJan25)} → ${formatTRY(yemekhane.latestPrice)} (rezervasyonsuz ${formatTRY(yemekhaneUnreserved.latestPrice)}).`
      : `Merkez Yemekhane öğrenci öğünü ${formatTRY(yemekhaneJan25)} → ${formatTRY(yemekhane.latestPrice)} seviyesine çıktı.`
    : `Yemekhane & Kafe grubu 2025=100 bazında ${formatNumber(diningGroup.latestIndex, 1)} düzeyinde.`;

  const transportTitle =
    egoAbonman && dolmusOgrenci
      ? `EGO öğrenci abonmanı ${formatTRY(egoAbonman.monthlyPrice[DISPLAY_START_PERIOD])} → ${formatTRY(egoAbonman.latestPrice)}, öğrenci dolmuşu ${formatTRY(dolmusOgrenci.latestPrice)} oldu.`
      : `Ulaştırma grubu 2025=100 bazında ${formatNumber(transportGroup.latestIndex, 1)} düzeyinde.`;

  const housingTitle =
    yurt4k && oe2k && kyk6
      ? `Beytepe 4K yurt ${formatTRY(yurt4k.latestPrice)}, Öğrenci Evleri ${formatTRY(oe2k.latestPrice)}, kampüs KYK Tip 6 ${formatTRY(kyk6.latestPrice)} oldu.`
      : `Konut & Barınma grubu 2025=100 bazında ${formatNumber(housingGroup.latestIndex, 1)} düzeyinde.`;

  return [
    {
      id: 'yemekhane',
      groupId: 'yemekhane_kafe',
      kicker: 'Yemekhane & Kafe',
      title: yemekhaneTitle,
      metric:
        yemekhane?.yoyChange !== null && yemekhane?.yoyChange !== undefined
          ? `${formatPct(yemekhane.yoyChange, 1, true)} öğün YoY`
          : `${formatPct(diningGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Grup yıllık ${formatPct(diningGroup.latestYoY, 1)} · 2025=100 kümülatif ${formatPct(diningGroup.cumulativeChange, 1, true)}`,
    },
    {
      id: 'ulastirma',
      groupId: 'ulastirma',
      kicker: 'Ulaştırma',
      title: transportTitle,
      metric:
        egoAbonman?.yoyChange !== null && egoAbonman?.yoyChange !== undefined
          ? `${formatPct(egoAbonman.yoyChange, 1, true)} abonman YoY`
          : `${formatPct(transportGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Grup yıllık ${formatPct(transportGroup.latestYoY, 1)} · 2025=100 kümülatif ${formatPct(transportGroup.cumulativeChange, 1, true)}`,
    },
    {
      id: 'barinma',
      groupId: 'barinma',
      kicker: 'Konut & Barınma',
      title: housingTitle,
      metric: `${formatPct(housingGroup.latestYoY, 1, true)} grup YoY`,
      detail: `2025=100 kümülatif ${formatPct(housingGroup.cumulativeChange, 1, true)} · Endeks ${formatNumber(housingGroup.latestIndex, 1)}`,
    },
    {
      id: 'gida',
      groupId: 'gida',
      kicker: 'Gıda & Market',
      title: `Beytepe ŞOK temel ürünleri ve Web TÜFE Gıda serisi ${displayMonthCount} aylık endeksi sürüklüyor.`,
      metric:
        latestWebTufeFoodYoY !== null
          ? `${formatPct(latestWebTufeFoodYoY, 2, true)} Web TÜFE Gıda`
          : `${formatPct(foodGroup.latestYoY, 1, true)} grup YoY`,
      detail: `Grup yıllık ${formatPct(foodGroup.latestYoY, 1)} · 2025=100 kümülatif ${formatPct(foodGroup.cumulativeChange, 1, true)}`,
    },
  ];
}

export const LATEST_WEB_TUFE_FOOD_SUBGROUPS: WebTufeSubgroup[] =
  webtufeJson.webtufe_food_subgroups_dec_2026 ?? [];
/** @deprecated Use report.latestFoodSubgroups or LATEST_WEB_TUFE_FOOD_SUBGROUPS */
export const WEB_TUFE_FOOD_SUBGROUPS_DEC_2026 = LATEST_WEB_TUFE_FOOD_SUBGROUPS;
export const EXCLUDED_TUIK_GROUPS = webtufeJson.tuik_2026_weights.excluded_groups;
export const COVERED_TUIK_WEIGHT_TOTAL = webtufeJson.tuik_2026_weights.covered_total;

export function computeIndexReport(weightProfile: WeightProfileId = 'student_budget'): IndexReport {
  const internalGroupIndices = {} as Record<GroupId, Record<string, number>>;
  const internalGroupMoM = {} as Record<GroupId, Record<string, number | null>>;
  const internalGroupYoY = {} as Record<GroupId, Record<string, number | null>>;

  const groups: ExpenditureGroup[] = GROUP_CONFIG.map((cfg) => {
    const records = VISIBLE_RECORDS_CACHE.filter((rec) => rec.item.groupId === cfg.id);
    const items = records.map((rec) => rec.item);
    const indexedRecords = records.filter(
      (rec) => rec.item.inIndex && rec.item.intraGroupWeight > 0
    );
    const totalIntraWeight = indexedRecords.reduce(
      (sum, rec) => sum + rec.item.intraGroupWeight,
      0
    );

    const fullIdx: Record<string, number> = {};
    const fullMoM: Record<string, number | null> = {};
    const fullYoY: Record<string, number | null> = {};

    for (let t = 0; t < INTERNAL_PERIODS.length; t++) {
      const p = INTERNAL_PERIODS[t];
      // Weighted Laspeyres index anchored at 2025-01 = 100
      let weightedSum = 0;
      for (const rec of indexedRecords) {
        weightedSum +=
          (rec.item.intraGroupWeight / totalIntraWeight) * rec.internalMonthlyIndex[p];
      }
      fullIdx[p] = weightedSum;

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

  const latestHeadline = headlineSeries[headlineSeries.length - 1];
  const previousHeadline = headlineSeries[headlineSeries.length - 2] ?? latestHeadline;
  const latestIndex = latestHeadline.index;
  const cumulativeChange = Number((latestIndex - 100).toFixed(2));

  const dataQuality = computeDataQuality(
    groups,
    getGroupWeight,
    weightTotal,
    latestWebTufeIsPrelim
  );

  const headlineHighlights = buildHeadlineHighlights(
    groups,
    allItems,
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
