import pricesJson from '../../data/prices.json';
import webtufeJson from '../../data/webtufe_and_weights.json';
import type {
  ConfidenceLevel,
  ExpenditureGroup,
  GroupId,
  HeadlinePoint,
  IndexReport,
  PriceObservation,
  TrackedItem,
  WeightProfileId,
} from '../types';
import { formatPeriodShort } from '../utils/format';
import { CALIBRATION_WEIGHT_BY_GROUP } from './academicCalibration';

// Dynamic monthly periods: 2023-01 .. latest available period in datasets (min 2026-12)
function detectLatestPeriod(): string {
  let maxPeriod = '2026-12';
  for (const row of webtufeJson.webtufe_monthly) {
    if (typeof row.period === 'string' && /^\d{4}-\d{2}$/.test(row.period) && row.period > maxPeriod) {
      maxPeriod = row.period;
    }
  }
  const categories = pricesJson.categories as Record<string, { items?: Array<{ observations?: Array<{ date: string }> }> }>;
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
  const candidates = [
    pricesJson.metadata?.generated_at,
    webtufeJson.metadata?.fetched_at,
  ].filter((d): d is string => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d));
  candidates.sort();
  return candidates[candidates.length - 1] ?? '2026-12-19';
}

export const PERIODS: string[] = (() => {
  const latest = detectLatestPeriod();
  const [endYear, endMonth] = latest.split('-').map((n) => parseInt(n, 10));
  const list: string[] = [];
  for (let year = 2023; year <= endYear; year++) {
    const maxM = year === endYear ? endMonth : 12;
    for (let month = 1; month <= maxM; month++) {
      list.push(`${year}-${String(month).padStart(2, '0')}`);
    }
  }
  return list;
})();

const LATEST_PERIOD = PERIODS[PERIODS.length - 1];
const PREV_YEAR_PERIOD = PERIODS.length >= 13 ? PERIODS[PERIODS.length - 13] : '2025-12';
const LAST_DATA_UPDATED = detectLastDataUpdated();

const BASE_PERIOD = '2023-01';
const WT_BASE_PERIOD = '2025-01';

type RawItem = {
  id: string;
  name: string;
  unit?: string;
  source?: string;
  observations: Array<{
    date: string;
    price: number;
    period?: string;
    price_min?: number;
    price_max?: number;
    confidence: string;
    source?: string;
    note?: string;
  }>;
};

const webtufeMap = new Map(
  webtufeJson.webtufe_monthly.map((row) => [row.period, row])
);

// Official TÜİK December YoY reference rates for 2023 & 2024 used strictly to back-chain
// Web TÜFE group indices prior to Web TÜFE's public Feb 2025 series start.
function buildWebTufeGroupIndex(
  field: 'food_wt_mom' | 'apparel_wt_mom' | 'comms_wt_mom' | 'alctob_wt_mom',
  tuik2023YoY: number,
  tuik2024YoY: number,
  jan2025BridgeMoM: number
): Record<string, number> {
  const m2023 = Math.pow(1 + tuik2023YoY / 100, 1 / 12) - 1;
  const m2024 = Math.pow(1 + tuik2024YoY / 100, 1 / 12) - 1;
  const idx: Record<string, number> = {};
  let current = 100;
  for (let i = 0; i < PERIODS.length; i++) {
    const p = PERIODS[i];
    if (i === 0) {
      idx[p] = 100;
      continue;
    }
    const wt = webtufeMap.get(p);
    const val = wt?.[field];
    if (val !== null && val !== undefined) {
      current = current * (1 + val / 100);
    } else if (p === '2025-01') {
      current = current * (1 + jan2025BridgeMoM);
    } else if (p.startsWith('2023-')) {
      current = current * (1 + m2023);
    } else if (p.startsWith('2024-')) {
      current = current * (1 + m2024);
    }
    idx[p] = current;
  }
  return idx;
}

const WEB_TUFE_FOOD_INDEX = buildWebTufeGroupIndex('food_wt_mom', 72.0, 43.6, 0.0386);
const WEB_TUFE_APPAREL_INDEX = buildWebTufeGroupIndex('apparel_wt_mom', 40.74, 32.32, -0.02);
const WEB_TUFE_COMMS_INDEX = buildWebTufeGroupIndex('comms_wt_mom', 51.02, 34.08, 0.025);
const WEB_TUFE_ALCTOB_INDEX = buildWebTufeGroupIndex('alctob_wt_mom', 71.26, 39.28, 0.02);

// Build Web TÜFE & TÜİK headline indices normalized to 2025-01 = 100 (exact public series from webtufe.com)
function buildBenchmarkIndices(): {
  wt2025: Record<string, number | null>;
  tuik2025: Record<string, number | null>;
} {
  const wt2025: Record<string, number | null> = {};
  const tuik2025: Record<string, number | null> = {};
  let wtVal = 100;
  let tuikVal = 100;

  for (const p of PERIODS) {
    if (p < WT_BASE_PERIOD) {
      wt2025[p] = null;
      tuik2025[p] = null;
      continue;
    }
    if (p === WT_BASE_PERIOD) {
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

function mapObservations(raw: RawItem['observations']): PriceObservation[] {
  return [...raw]
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((o) => ({
      date: o.date,
      price: o.price,
      period: o.period,
      priceMin: o.price_min,
      priceMax: o.price_max,
      confidence: (o.confidence as ConfidenceLevel) || 'verified',
      source: o.source,
      note: o.note,
    }));
}

function findRawItem(categoryKey: string, itemId: string): RawItem {
  const categories = pricesJson.categories as Record<string, { items?: RawItem[] }>;
  const found = categories[categoryKey]?.items?.find((i) => i.id === itemId);
  if (!found) {
    throw new Error(`Missing dataset item: ${categoryKey}.${itemId}`);
  }
  return found;
}

/**
 * Compute monthly price & index (2023-01 = 100) for a step-tariff series.
 * If an item's first observation is after 2023-01, we carry its earliest observation
 * backwards flat only until its first observed date (or anchor via food chain if 'interpolated_chain').
 */
function buildItemSeries(
  observations: PriceObservation[],
  mode: TrackedItem['seriesMode']
): { monthlyPrice: Record<string, number>; monthlyIndex: Record<string, number> } {
  const monthlyPrice: Record<string, number> = {};
  const monthlyIndex: Record<string, number> = {};

  const wtChainMap: Partial<Record<TrackedItem['seriesMode'], Record<string, number>>> = {
    webtufe_food_chain: WEB_TUFE_FOOD_INDEX,
    webtufe_apparel_chain: WEB_TUFE_APPAREL_INDEX,
    webtufe_comms_chain: WEB_TUFE_COMMS_INDEX,
    webtufe_alctob_chain: WEB_TUFE_ALCTOB_INDEX,
  };
  const wtChain = wtChainMap[mode];
  if (wtChain) {
    for (const p of PERIODS) {
      monthlyIndex[p] = wtChain[p];
      monthlyPrice[p] = Number(wtChain[p].toFixed(2));
    }
    return { monthlyPrice, monthlyIndex };
  }

  if (observations.length === 0) {
    return { monthlyPrice, monthlyIndex };
  }

  if (mode === 'snapshot_only') {
    const latest = observations[observations.length - 1];
    monthlyPrice[LATEST_PERIOD] = latest.price;
    monthlyIndex[LATEST_PERIOD] = 100;
    return { monthlyPrice, monthlyIndex };
  }

  if (mode === 'step') {
    for (const p of PERIODS) {
      // Find latest observation whose YYYY-MM <= p
      let active: PriceObservation | null = null;
      for (const obs of observations) {
        if (obs.date.slice(0, 7) <= p) {
          active = obs;
        }
      }
      monthlyPrice[p] = active ? active.price : observations[0].price;
    }
    const base = monthlyPrice[BASE_PERIOD] || observations[0].price;
    for (const p of PERIODS) {
      monthlyIndex[p] = (monthlyPrice[p] / base) * 100;
    }
    return { monthlyPrice, monthlyIndex };
  }

  // 'interpolated_chain': anchors exact observed dates for ŞOK / Coffy / CoffeeLAB,
  // and bridges gaps smoothly proportional to Web TÜFE food index trajectory
  // so there are no artificial flatlines or cliff jumps between sparse catalog dates.
  const obsPoints = observations.map((o) => ({
    period: o.date.slice(0, 7) < BASE_PERIOD ? BASE_PERIOD : o.date.slice(0, 7),
    price: o.price,
  }));
  // Deduplicate by period (keep latest)
  const byPeriod = new Map<string, number>();
  for (const pt of obsPoints) byPeriod.set(pt.period, pt.price);
  const anchors = PERIODS.filter((p) => byPeriod.has(p)).map((p) => ({
    period: p,
    idx: PERIODS.indexOf(p),
    price: byPeriod.get(p)!,
  }));

  for (let i = 0; i < PERIODS.length; i++) {
    const p = PERIODS[i];
    if (byPeriod.has(p)) {
      monthlyPrice[p] = byPeriod.get(p)!;
      continue;
    }
    const prev = [...anchors].reverse().find((a) => a.idx < i);
    const next = anchors.find((a) => a.idx > i);

    if (prev && next) {
      // Scale progress between prev and next using Web TÜFE food index curve
      const fPrev = WEB_TUFE_FOOD_INDEX[prev.period];
      const fNext = WEB_TUFE_FOOD_INDEX[next.period];
      const fCur = WEB_TUFE_FOOD_INDEX[p];
      const t = fNext === fPrev ? (i - prev.idx) / (next.idx - prev.idx) : (fCur - fPrev) / (fNext - fPrev);
      monthlyPrice[p] = prev.price + (next.price - prev.price) * Math.max(0, Math.min(1, t));
    } else if (!prev && next) {
      // Back-project prior to first catalog observation using Web TÜFE food index ratio
      const ratio = WEB_TUFE_FOOD_INDEX[p] / WEB_TUFE_FOOD_INDEX[next.period];
      monthlyPrice[p] = next.price * ratio;
    } else if (prev && !next) {
      const ratio = WEB_TUFE_FOOD_INDEX[p] / WEB_TUFE_FOOD_INDEX[prev.period];
      monthlyPrice[p] = prev.price * ratio;
    }
  }

  const base = monthlyPrice[BASE_PERIOD] || anchors[0].price;
  for (const p of PERIODS) {
    monthlyIndex[p] = (monthlyPrice[p] / base) * 100;
  }
  return { monthlyPrice, monthlyIndex };
}

type WebTufeMonthlySubgroup = {
  name: string;
  weight: number;
  mom: number;
  yoy: number;
  yoy_contrib: number;
  monthly: Array<{ period: string; mom: number }>;
};

const WEBTUFE_APPAREL_SUBGROUPS_MONTHLY: WebTufeMonthlySubgroup[] =
  (webtufeJson as { webtufe_apparel_subgroups_monthly_dec_2026?: WebTufeMonthlySubgroup[] })
    .webtufe_apparel_subgroups_monthly_dec_2026 ?? [];

const WEBTUFE_ALCTOB_SUBGROUPS_MONTHLY: WebTufeMonthlySubgroup[] =
  (webtufeJson as { webtufe_alctob_subgroups_monthly_dec_2026?: WebTufeMonthlySubgroup[] })
    .webtufe_alctob_subgroups_monthly_dec_2026 ?? [];

const WEBTUFE_SUBGROUP_SLUGS: Record<string, string> = {
  'Kadın ve kız çocuk giysileri': 'kadin_kiz_cocuk_giysileri',
  'Erkek ve erkek çocuk giysileri': 'erkek_erkek_cocuk_giysileri',
  'Erkek ayakkabıları': 'erkek_ayakkabilari',
  'Kadın ayakkabıları': 'kadin_ayakkabilari',
  'Diğer giyim eşyaları': 'diger_giyim_esyalari',
  Sigaralar: 'sigaralar',
  'İçkiler ve likörler': 'ickiler_ve_likorler',
  Biralar: 'biralar',
  'Şarap, üzümden': 'sarap_uzumden',
};

function slugifyTr(value: string): string {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

function buildWebTufeSubgroupObservations(subgroup: WebTufeMonthlySubgroup): PriceObservation[] {
  const monthly = [...(subgroup.monthly ?? [])].sort((a, b) => a.period.localeCompare(b.period));
  let level = 100;
  return monthly.map((row, index) => {
    if (index > 0) {
      level *= 1 + row.mom / 100;
    }
    return {
      date: `${row.period}-24`,
      price: Number(level.toFixed(2)),
      confidence: 'webtufe' as ConfidenceLevel,
      source: 'webtufe.com',
      note: `Web TÜFE alt grup aylık %${row.mom.toFixed(2)}`,
    };
  });
}

function makeWebTufeSubgroupItems(config: {
  subgroups: WebTufeMonthlySubgroup[];
  groupId: GroupId;
  idPrefix: string;
  namePrefix: string;
  shortNamePrefix: string;
  sourceLabel: string;
}): TrackedItem[] {
  return config.subgroups
    .filter((s) => s && typeof s.name === 'string' && Array.isArray(s.monthly) && s.monthly.length >= 2)
    .map((subgroup) => {
      const slug = WEBTUFE_SUBGROUP_SLUGS[subgroup.name] ?? slugifyTr(subgroup.name);
      const observations = buildWebTufeSubgroupObservations(subgroup);
      const latestMomentum = subgroup.monthly[subgroup.monthly.length - 1]?.mom;
      return makeItem({
        id: `${config.idPrefix}${slug}`,
        groupId: config.groupId,
        name: `${config.namePrefix} · ${subgroup.name}`,
        shortName: `${config.shortNamePrefix} — ${subgroup.name}`,
        unit: 'Endeks (Ara 2025=100)',
        sourceLabel: config.sourceLabel,
        dataOrigin: 'webtufe',
        intraGroupWeight: 0,
        inIndex: false,
        seriesMode: 'step',
        confidence: 'webtufe',
        observations: observations.map((obs, idx) =>
          idx === observations.length - 1 && typeof latestMomentum === 'number'
            ? {
                ...obs,
                note: `${obs.note} · Yıllık %${subgroup.yoy.toFixed(2)} · Ağırlık %${subgroup.weight.toFixed(2)}`,
              }
            : obs
        ),
      });
    });
}

function makeItem(config: {
  id: string;
  groupId: GroupId;
  name: string;
  shortName: string;
  unit: string;
  sourceLabel: string;
  dataOrigin: TrackedItem['dataOrigin'];
  intraGroupWeight: number;
  inIndex: boolean;
  seriesMode: TrackedItem['seriesMode'];
  confidence: ConfidenceLevel;
  observations: PriceObservation[];
}): TrackedItem {
  const { monthlyPrice, monthlyIndex } = buildItemSeries(config.observations, config.seriesMode);
  const latestObs = config.observations[config.observations.length - 1];
  const isWtChain = config.seriesMode.startsWith('webtufe_');
  const latestPrice = isWtChain
    ? Number((monthlyIndex[LATEST_PERIOD] ?? 100).toFixed(1))
    : latestObs.price;

  let yoyChange: number | null = null;
  let threeYearChange: number | null = null;
  let totalChange: number | null = null;

  if (config.inIndex && monthlyIndex[LATEST_PERIOD] && monthlyIndex[PREV_YEAR_PERIOD]) {
    yoyChange = ((monthlyIndex[LATEST_PERIOD] / monthlyIndex[PREV_YEAR_PERIOD]) - 1) * 100;
  }
  if (config.inIndex && monthlyIndex[LATEST_PERIOD] && monthlyIndex['2023-12']) {
    threeYearChange = ((monthlyIndex[LATEST_PERIOD] / monthlyIndex['2023-12']) - 1) * 100;
  }
  if (config.observations.length >= 2) {
    const first = config.observations[0].price;
    const last = config.observations[config.observations.length - 1].price;
    if (first > 0) totalChange = ((last / first) - 1) * 100;
  } else if (isWtChain) {
    totalChange = (monthlyIndex[LATEST_PERIOD] ?? 100) - 100;
  }

  return {
    ...config,
    monthlyIndex,
    monthlyPrice,
    latestPrice,
    latestDate: latestObs ? latestObs.date : LAST_DATA_UPDATED,
    yoyChange,
    threeYearChange,
    totalChange,
  };
}

function fromRaw(
  categoryKey: string,
  rawId: string,
  overrides: {
    groupId: GroupId;
    shortName: string;
    unit?: string;
    sourceLabel: string;
    dataOrigin: TrackedItem['dataOrigin'];
    intraGroupWeight: number;
    inIndex: boolean;
    seriesMode: TrackedItem['seriesMode'];
    confidence?: ConfidenceLevel;
    name?: string;
  }
): TrackedItem {
  const raw = findRawItem(categoryKey, rawId);
  const obs = mapObservations(raw.observations);
  const dominantConfidence =
    overrides.confidence ?? obs[obs.length - 1]?.confidence ?? 'verified';
  return makeItem({
    id: raw.id,
    groupId: overrides.groupId,
    name: overrides.name ?? raw.name,
    shortName: overrides.shortName,
    unit: overrides.unit ?? raw.unit ?? 'TRY',
    sourceLabel: overrides.sourceLabel,
    dataOrigin: overrides.dataOrigin,
    intraGroupWeight: overrides.intraGroupWeight,
    inIndex: overrides.inIndex,
    seriesMode: overrides.seriesMode,
    confidence: dominantConfidence,
    observations: obs,
  });
}

// Build all tracked items grouped cleanly by TÜİK COICOP-2018 expenditure groups
function buildAllItems(): TrackedItem[] {
  // Synthetic Web TÜFE food chain observations (annual checkpoints + latest)
  const wtFoodObs: PriceObservation[] = webtufeJson.webtufe_monthly.map((row) => ({
    date: `${row.period}-24`,
    price: Number(WEB_TUFE_FOOD_INDEX[row.period].toFixed(2)),
    confidence: 'webtufe',
    source: 'webtufe.com',
    note:
      row.food_wt_yoy !== null
        ? `Web TÜFE Gıda Aylık %${row.food_wt_mom?.toFixed(2)} · Yıllık %${row.food_wt_yoy.toFixed(2)}`
        : `Web TÜFE Gıda Aylık %${row.food_wt_mom?.toFixed(2)}`,
  }));

  return [
    // =========================================================================
    // 01 · GIDA VE ALKOLSÜZ İÇECEKLER (Hacettepe ŞOK öncelikli + Web TÜFE Gıda)
    // =========================================================================
    fromRaw('sok_market', 'sok_evin_aycicek_1l', {
      groupId: 'gida',
      shortName: 'Evin Ayçiçek Yağı 1 L (ŞOK)',
      unit: '₺/L',
      sourceLabel: 'Beytepe ŞOK / Katalog Arşivi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_evin_aycicek_5l', {
      groupId: 'gida',
      shortName: 'Evin Ayçiçek Yağı 5 L (ŞOK)',
      unit: '₺/5L',
      sourceLabel: 'Beytepe ŞOK / Katalog & Basın Arşivi (2023–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_deren_harman_cay_1kg', {
      groupId: 'gida',
      shortName: 'Deren Harman Çay 1 kg (ŞOK)',
      unit: '₺/kg',
      sourceLabel: 'Beytepe ŞOK / okatalog (2024–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 4,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_deren_rize_cay_1kg', {
      groupId: 'gida',
      shortName: 'Deren Rize Çay 1 kg (ŞOK)',
      unit: '₺/kg',
      sourceLabel: 'Beytepe ŞOK / okatalog (2024–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 4,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_piyale_makarna_500g', {
      groupId: 'gida',
      shortName: 'Piyale Makarna 500 g (ŞOK)',
      unit: '₺/paket',
      sourceLabel: 'Beytepe ŞOK / okatalog & akakçe (2023–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 9,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_anadolu_pilavlik_bulgur_1kg', {
      groupId: 'gida',
      shortName: 'Anadolu Mutfağı Bulgur 1 kg (ŞOK)',
      unit: '₺/kg',
      sourceLabel: 'Beytepe ŞOK / okatalog & akakçe (2023–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 7,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_mis_bakraclik_sut_1l', {
      groupId: 'gida',
      shortName: 'Mis Bakraçlık Tam Yağlı Süt 1 L (ŞOK)',
      unit: '₺/L',
      sourceLabel: 'Beytepe ŞOK / okatalog (2025–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 6,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_yumurta_30_m', {
      groupId: 'gida',
      shortName: "Anadolu Çiftliği 30'lu M Yumurta (ŞOK)",
      unit: '₺/koli',
      sourceLabel: 'Beytepe ŞOK / Katalog & Basın Arşivi (2023–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 3,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    fromRaw('sok_market', 'sok_yumurta_15_l', {
      groupId: 'gida',
      shortName: "Anadolu Çiftliği 15'li Yumurta (ŞOK)",
      unit: '₺/koli',
      sourceLabel: 'Beytepe ŞOK / akakçe',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 2,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'catalog_archive',
    }),
    makeItem({
      id: 'webtufe_gida_genel',
      groupId: 'gida',
      name: 'Web TÜFE · Gıda ve Alkolsüz İçecekler Endeksi (Taze Sebze, Et, Ekmek, Peynir, Süt vb.)',
      shortName: 'Web TÜFE Gıda Sepeti (Tamamlayıcı)',
      unit: 'Endeks (2023=100)',
      sourceLabel: 'webtufe.com (23 Aylık Kesin Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 55,
      inIndex: true,
      seriesMode: 'webtufe_food_chain',
      confidence: 'webtufe',
      observations: wtFoodObs,
    }),
    // 2026 baseline ŞOK items (displayed in Basket Explorer, not back-projected into 2023 index)
    fromRaw('sok_market', 'sok_mis_uht_yarim_yagli_sut_1l', {
      groupId: 'gida',
      shortName: 'Mis UHT Yarım Yağlı Süt 1 L (ŞOK)',
      unit: '₺/L',
      sourceLabel: 'Beytepe ŞOK / okatalog (2025–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'interpolated_chain',
    }),
    fromRaw('sok_market', 'sok_mis_uht_tam_yagli_sut_1l', {
      groupId: 'gida',
      shortName: 'Mis UHT Tam Yağlı Süt (%3.1) 1 L (ŞOK)',
      unit: '₺/L',
      sourceLabel: 'Beytepe ŞOK / okatalog (2024–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'interpolated_chain',
    }),
    fromRaw('sok_market', 'sok_anadolu_osmancik_pirinc_1kg', {
      groupId: 'gida',
      shortName: 'Anadolu Mutfağı Osmancık Pirinç 1 kg (ŞOK)',
      unit: '₺/kg',
      sourceLabel: 'Cepte Şok · Otomatik Takip',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('sok_market', 'sok_anadolu_kirmizi_mercimek_1kg', {
      groupId: 'gida',
      shortName: 'Anadolu Mutfağı Kırmızı Mercimek 1 kg (ŞOK)',
      unit: '₺/kg',
      sourceLabel: 'Cepte Şok · Otomatik Takip',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),

    // =========================================================================
    // 02 · ULAŞTIRMA (EGO Abonman, Bilet, Ankara Dolmuş, Araç Pulu & Otopark)
    // =========================================================================
    fromRaw('ankara_ego', 'ego_ogrenci_abonman', {
      groupId: 'ulastirma',
      shortName: 'EGO Aylık Sınırsız Öğrenci Abonmanı',
      unit: '₺/ay',
      sourceLabel: 'ABB / EGO / UKOME',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 40,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('ankara_ego', 'ego_ogrenci_tek_binis', {
      groupId: 'ulastirma',
      shortName: 'EGO Öğrenci Tek Biniş (Otobüs/Metro)',
      unit: '₺/biniş',
      sourceLabel: 'ABB / EGO / UKOME',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 20,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('ankara_dolmus', 'dolmus_ogrenci', {
      groupId: 'ulastirma',
      shortName: 'Ankara Dolmuş Öğrenci Tarifesi',
      unit: '₺/biniş',
      sourceLabel: 'Ankara Minibüsçüler Odası',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 15,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('ankara_dolmus', 'dolmus_kisa_mesafe', {
      groupId: 'ulastirma',
      shortName: 'Ankara Dolmuş Kısa Mesafe (İndi-Bindi)',
      unit: '₺/biniş',
      sourceLabel: 'Ankara Minibüsçüler Odası',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('ankara_ego', 'ego_tam_tek_binis', {
      groupId: 'ulastirma',
      shortName: 'EGO Tam Tek Biniş',
      unit: '₺/biniş',
      sourceLabel: 'ABB / EGO / UKOME',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_tasit_tanitim_pulu_ogrenci', {
      groupId: 'ulastirma',
      shortName: 'Hacettepe Öğrenci Taşıt Tanıtım Pulu (Sticker)',
      unit: '₺/yıl',
      sourceLabel: 'Hacettepe Koruma & Güvenlik',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_sihhiye_otopark_ogrenci', {
      groupId: 'ulastirma',
      shortName: 'Sıhhiye 5 Nolu Otopark Öğrenci Aboneliği',
      unit: '₺/yıl',
      sourceLabel: 'Hacettepe SKSDB',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('ankara_dolmus', 'dolmus_uzun_mesafe', {
      groupId: 'ulastirma',
      shortName: 'Ankara Dolmuş Uzun Mesafe',
      unit: '₺/biniş',
      sourceLabel: 'Ankara Minibüsçüler Odası',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),

    // =========================================================================
    // 03 · KONUT VE BARINMA (HÜ Yurt, Öğrenci Evleri, Konukevi, KYK, Özel Yurt, Kira)
    // =========================================================================
    fromRaw('hacettepe_yurtlar', 'hu_yurt_4k_standart', {
      groupId: 'barinma',
      shortName: 'Beytepe & Sıhhiye Yurtları (4 Kişilik, 18 m²)',
      unit: '₺/ay',
      sourceLabel: 'Hacettepe SKSDB Resmi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 20,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_yurtlar', 'hu_beytepe_oe_2k_14m2', {
      groupId: 'barinma',
      shortName: 'Beytepe Öğrenci Evleri (2K, A–J Blok)',
      unit: '₺/ay',
      sourceLabel: 'Hacettepe SKSDB Resmi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 16,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_yurtlar', 'hu_beytepe_oe_2k_19m2', {
      groupId: 'barinma',
      shortName: 'Beytepe Öğrenci Evleri (2K, K–L–N Blok)',
      unit: '₺/ay',
      sourceLabel: 'Hacettepe SKSDB Resmi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 9,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_yurtlar', 'hu_beytepe_oe_1k_studyo', {
      groupId: 'barinma',
      shortName: 'Beytepe Öğrenci Evleri (1K Stüdyo 1+1)',
      unit: '₺/ay',
      sourceLabel: 'Hacettepe SKSDB Resmi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 6,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_yurtlar', 'hu_sihhiye_oe_2k', {
      groupId: 'barinma',
      shortName: 'Sıhhiye Öğrenci Evleri (2 Kişilik)',
      unit: '₺/ay',
      sourceLabel: 'Hacettepe SKSDB Resmi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 7,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_konukevleri', 'hu_konukevi1_tek_standart', {
      groupId: 'barinma',
      shortName: 'Sıhhiye Konukevi-1 (Standart Tek)',
      unit: '₺/ay',
      sourceLabel: 'Hacettepe SKSDB Resmi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 6,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('genel_kyk', 'kyk_tip_6', {
      groupId: 'barinma',
      shortName: 'KYK Tip 6 (Beytepe Alev Alatlı & Emine Şerife)',
      unit: '₺/ay',
      sourceLabel: 'GSB / KYGM',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 14,
      inIndex: true,
      seriesMode: 'step',
      confidence: 'verified',
    }),
    fromRaw('genel_kyk', 'kyk_tip_1', {
      groupId: 'barinma',
      shortName: 'Genel KYK Tip 1 (Taban Tarife)',
      unit: '₺/ay',
      sourceLabel: 'GSB / KYGM',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'step',
      confidence: 'verified',
    }),
    fromRaw('genel_kyk', 'kyk_tip_4', {
      groupId: 'barinma',
      shortName: 'Genel KYK Tip 4 (Orta Segment)',
      unit: '₺/ay',
      sourceLabel: 'GSB / KYGM',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'step',
      confidence: 'verified',
    }),
    // Beytepe Student Housing Belt Rental Indices (BETAM Sahibindex + Endeksa / Emlakjet)
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'betam_ankara_kira_m2', {
      groupId: 'barinma',
      shortName: 'Ankara Kiralık Konut Birim Fiyatı (BETAM Sahibindex)',
      unit: '₺/m²',
      sourceLabel: 'BETAM / sahibinden.com (19 Ay)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 12,
      inIndex: true,
      seriesMode: 'step',
      confidence: 'verified',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'endeksa_cankaya_kira_m2', {
      groupId: 'barinma',
      shortName: 'Çankaya Kiralık Konut (Beytepe–Yaşamkent–Çayyolu–Koru)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'endeksa_etimesgut_kira_m2', {
      groupId: 'barinma',
      shortName: 'Etimesgut Kiralık Konut (Yapracık–Atayurt Aksı)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_yasamkent_m2', {
      groupId: 'barinma',
      shortName: 'Yaşamkent Kiralık (Çankaya · Ort. ~35.000 ₺)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa / Emlakjet (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_konutkent_m2', {
      groupId: 'barinma',
      shortName: 'Konutkent Kiralık (Çankaya · 1+1/2+1 ~36.500 ₺)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa / Emlakjet (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_koru_m2', {
      groupId: 'barinma',
      shortName: 'Koru Kiralık (Çankaya · Ort. ~59.000 ₺)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa / Emlakjet (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_cayyolu_m2', {
      groupId: 'barinma',
      shortName: 'Çayyolu Kiralık (Çankaya · 200 m² Ort. ~79.000 ₺)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa / Emlakjet (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_beytepe_m2', {
      groupId: 'barinma',
      shortName: 'Beytepe Kiralık (Çankaya · 1+1/2+1 45–55k ₺)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa / Emlakjet (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_bilkent_universiteler_m2', {
      groupId: 'barinma',
      shortName: 'Bilkent / Üniversiteler Kiralık (Çankaya · Ort. ~70k ₺)',
      unit: '₺/m²',
      sourceLabel: 'Endeksa / Emlakjet (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('ankara_ogrenci_kira_bolgeleri', 'kira_yapracik_atayurt_m2', {
      groupId: 'barinma',
      shortName: 'Yapracık & Atayurt TOKİ Kiralık (Etimesgut · 2+1 18–25k ₺)',
      unit: '₺/m²',
      sourceLabel: 'Emlakjet / Hepsiemlak (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    // Special campus private dorms (2024/2026 Reddit reports - shown in explorer)
    fromRaw('kampus_ozel_yurtlar', 'atatepe_2k_yillik', {
      groupId: 'barinma',
      shortName: 'Atatepe Yurdu (2 Kişilik Taksitli)',
      unit: '₺/ay',
      sourceLabel: 'r/Hacettepe (2024–2026 Arşivi)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('kampus_ozel_yurtlar', 'atatepe_1k_aylik', {
      groupId: 'barinma',
      shortName: 'Atatepe Yurdu (1 Kişilik Taksitli)',
      unit: '₺/ay',
      sourceLabel: 'r/Hacettepe (2026-27 Erken Kayıt)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_ozel_yurtlar', 'atatepe_3k_aylik', {
      groupId: 'barinma',
      shortName: 'Atatepe Yurdu (3 Kişilik, 2024-25)',
      unit: '₺/ay',
      sourceLabel: 'r/Hacettepe (Eyl 2024 Teyitli)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_ozel_yurtlar', 'parlar_2k_aylik', {
      groupId: 'barinma',
      shortName: 'Parlar Kız Öğrenci Evi (2 Kişilik)',
      unit: '₺/ay',
      sourceLabel: 'r/Hacettepe (Tem 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_ozel_yurtlar', 'parlar_1k_aylik', {
      groupId: 'barinma',
      shortName: 'Parlar Kız Öğrenci Evi (1 Kişilik)',
      unit: '₺/ay',
      sourceLabel: 'r/Hacettepe (Tem 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),

    // =========================================================================
    // 04 · YEMEKHANE, LOKANTA VE KAFE (HÜ Yemekhane 1. öncelik + Kantin + BAM/City)
    // =========================================================================
    fromRaw('hacettepe_yemekhane', 'hu_yemekhane_ogun_ogrenci', {
      groupId: 'yemekhane_kafe',
      shortName: 'Hacettepe Yemekhane (Rezervasyonlu Öğün)',
      unit: '₺/öğün',
      sourceLabel: 'Hacettepe SKSDB & r/Hacettepe',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 45,
      inIndex: true,
      seriesMode: 'step',
      confidence: 'verified',
    }),
    fromRaw('hacettepe_yemekhane', 'hu_yemekhane_kahvalti_ogrenci', {
      groupId: 'yemekhane_kafe',
      shortName: 'Hacettepe Yemekhane (Öğrenci Kahvaltı)',
      unit: '₺/öğün',
      sourceLabel: 'Hacettepe SKSDB',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 15,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('kampus_kantin_ve_otomat', 'kantin_cay', {
      groupId: 'yemekhane_kafe',
      shortName: 'Fakülte Kantini (Bardak Çay)',
      unit: '₺/adet',
      sourceLabel: 'Kampüs Gözlemi (Tahmini)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 8,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('kampus_kantin_ve_otomat', 'kantin_tost', {
      groupId: 'yemekhane_kafe',
      shortName: 'Fakülte Kantini (Kaşarlı/Karışık Tost)',
      unit: '₺/adet',
      sourceLabel: 'Kampüs Gözlemi (Tahmini)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 12,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('kampus_kafe_zincir', 'coffeelab_filtre_kahve', {
      groupId: 'yemekhane_kafe',
      shortName: 'CoffeeLAB Hacettepe (Filtre Kahve)',
      unit: '₺/adet',
      sourceLabel: 'Yemeksepeti / Menü Arşivi',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'press_reported',
    }),
    fromRaw('kampus_kafe_zincir', 'coffy_filtre_kahve', {
      groupId: 'yemekhane_kafe',
      shortName: 'Coffy Hacettepe BAM (Filtre Kahve)',
      unit: '₺/adet',
      sourceLabel: 'Coffy / Yemeksepeti',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'interpolated_chain',
      confidence: 'press_reported',
    }),
    // 2026 campus dining snapshots (baseline T0)
    fromRaw('hacettepe_yemekhane', 'hu_yemekhane_ogun_rezervasyonsuz', {
      groupId: 'yemekhane_kafe',
      shortName: 'Hacettepe Yemekhane (Rezervasyonsuz)',
      unit: '₺/öğün',
      sourceLabel: 'SKSDB & r/Hacettepe (Eyl 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'parlar_cati_acik_bufe_yemek', {
      groupId: 'yemekhane_kafe',
      shortName: 'Çatı Açık Büfe — Parlar (100 g Yemek)',
      unit: '₺/100g',
      sourceLabel: 'caticafe.com · Otomatik Cron',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'pilavita_tavuklu_pilav', {
      groupId: 'yemekhane_kafe',
      shortName: 'Pilavita City Center (Tavuklu Pilav)',
      unit: '₺/porsiyon',
      sourceLabel: 'qrdos.tr / Yemeksepeti (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'queens_burger_classic_menu', {
      groupId: 'yemekhane_kafe',
      shortName: "Queen's Burger BAM (Classic Menü)",
      unit: '₺/menü',
      sourceLabel: 'Yemeksepeti / TGO (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_ev_yemegi_kg', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Ev Yemekleri / Açık Büfe (Kiloluk)',
      unit: '₺/kg',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (70 ₺/100g)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_meze_kg', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Meze & Zeytinyağlı (Kiloluk)',
      unit: '₺/kg',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (60 ₺/100g)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_izgara_tavuk_kg', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Izgara Tavuk Göğüs (Kiloluk)',
      unit: '₺/kg',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (500g=350 ₺)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_pilav_ustu_tavuk', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Pilav Üstü Tavuk',
      unit: '₺/tabak',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_crossfit_menu', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Hacettepe Crossfit Menü',
      unit: '₺/menü',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_hamburger', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Atatepe Hamburger',
      unit: '₺/porsiyon',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_margarita_pizza', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Margarita Pizza',
      unit: '₺/adet',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_kasarli_tost', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Kaşarlı Tost',
      unit: '₺/adet',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('kampus_yeme_icme', 'atatepe_costa_filtre_kahve', {
      groupId: 'yemekhane_kafe',
      shortName: 'Atatepe Cafe — Costa Filtre Kahve',
      unit: '₺/fincan',
      sourceLabel: 'FineDine QR Menü · Otomatik Cron (Ara 2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),

    // =========================================================================
    // 05 · SPOR, DİNLENCE VE KÜLTÜR (Hacettepe Atletik Havuz & Fitness + Kütüphane)
    // =========================================================================
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_havuz_12ay', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Havuz 12 Aylık (Öğrenci)',
      unit: '₺/yıl',
      sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 30,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_havuz_3ay', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Havuz 3 Aylık (Öğrenci)',
      unit: '₺/3ay',
      sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 20,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_havuz_gunluk', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Havuz Günübirlik',
      unit: '₺/giriş',
      sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 15,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_fitness_12ay', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Fitness 12 Aylık (Öğrenci)',
      unit: '₺/yıl',
      sourceLabel: 'Hacettepe SKSDB / Atletik PDF',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 25,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_kombine_2026', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Havuz+Fitness 12 Ay',
      unit: '₺/yıl',
      sourceLabel: 'Hacettepe Atletik PDF (2025–26)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_havuz_6ay', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Havuz 6 Aylık (Öğrenci)',
      unit: '₺/6ay',
      sourceLabel: 'HacettepeAtletik Resmî Tarife (Öğrenci)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_fitness_3ay', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Fitness 3 Aylık (Öğrenci)',
      unit: '₺/3ay',
      sourceLabel: 'HacettepeAtletik Resmî Tarife (Öğrenci)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_fitness_6ay', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Fitness 6 Aylık (Öğrenci)',
      unit: '₺/6ay',
      sourceLabel: 'HacettepeAtletik Resmî Tarife (Öğrenci)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_personel_12ay_havuz', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Personel/Emekli Havuz 12 Aylık',
      unit: '₺/yıl',
      sourceLabel: 'HacettepeAtletik Resmî Tarife (Personel/Emekli)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_atletik_ve_otopark', 'hu_atletik_mezun_12ay_havuz', {
      groupId: 'spor_kultur',
      shortName: 'Hacettepe Atletik — Mezun Havuz 12 Aylık',
      unit: '₺/yıl',
      sourceLabel: 'HacettepeAtletik Resmî Tarife (Mezun)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_diger_resmi_ucretler', 'hu_kutuphane_gecikme', {
      groupId: 'spor_kultur',
      shortName: 'Kütüphane Günlük Kitap Gecikme Bedeli (Öğrenci)',
      unit: '₺/gün',
      sourceLabel: 'Hacettepe Kütüphane (library.hacettepe.edu.tr)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),

    // =========================================================================
    // 06 · EĞİTİM VE KAMPÜS HİZMETLERİ (Resmî Gazete Katkı Payı + Hacettepe SBE Tezsiz YL)
    // =========================================================================
    fromRaw('hacettepe_diger_resmi_ucretler', 'hu_katki_payi_muhendislik_uzatmali', {
      groupId: 'egitim_kampus',
      shortName: 'Katkı Payı Tavanı — Mühendislik (Uzatmalı)',
      unit: '₺/yıl',
      sourceLabel: 'Resmî Gazete Kararları (2022–2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 45,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_diger_resmi_ucretler', 'hu_tezsiz_yl_sbe', {
      groupId: 'egitim_kampus',
      shortName: 'SBE Tezsiz YL — Bilişim Hukuku (Kredi Başı)',
      unit: '₺/kredi',
      sourceLabel: 'Hacettepe SBE Resmi (2023–2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 30,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_diger_resmi_ucretler', 'hu_tezsiz_yl_mba', {
      groupId: 'egitim_kampus',
      shortName: 'SBE Tezsiz YL — İşletme MBA (Kredi Başı)',
      unit: '₺/kredi',
      sourceLabel: 'Hacettepe SBE Resmi (2023–2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 25,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('hacettepe_diger_resmi_ucretler', 'hu_tomer_sinav_2026', {
      groupId: 'egitim_kampus',
      shortName: 'HÜ-TÖMER Türkçe Yeterlilik Sınavı',
      unit: '₺/sınav',
      sourceLabel: 'HÜ-TÖMER Resmi (2026)',
      dataOrigin: 'hacettepe',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'snapshot_only',
    }),
    fromRaw('osym_sinav_ucretleri', 'osym_kpss_lisans_gygk', {
      groupId: 'egitim_kampus',
      shortName: 'ÖSYM KPSS Lisans — GYGK Oturumu',
      unit: '₺/oturum',
      sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('osym_sinav_ucretleri', 'osym_kpss_lisans_alan', {
      groupId: 'egitim_kampus',
      shortName: 'ÖSYM KPSS Lisans — Alan Bilgisi (Her Oturum)',
      unit: '₺/oturum',
      sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('osym_sinav_ucretleri', 'osym_kpss_onlisans', {
      groupId: 'egitim_kampus',
      shortName: 'ÖSYM KPSS Ön Lisans Oturumu',
      unit: '₺/oturum',
      sourceLabel: 'ÖSYM Başvuru Kılavuzları (2024–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('osym_sinav_ucretleri', 'osym_ales', {
      groupId: 'egitim_kampus',
      shortName: 'ÖSYM ALES/1 Sınav Ücreti',
      unit: '₺/sınav',
      sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('osym_sinav_ucretleri', 'osym_yds', {
      groupId: 'egitim_kampus',
      shortName: 'ÖSYM YDS/1 Sınav Ücreti',
      unit: '₺/sınav',
      sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),
    fromRaw('osym_sinav_ucretleri', 'osym_yks_oturum', {
      groupId: 'egitim_kampus',
      shortName: 'ÖSYM YKS Oturum Ücreti (TYT/AYT/YDT)',
      unit: '₺/oturum',
      sourceLabel: 'ÖSYM Başvuru Kılavuzları (2023–2026)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 0,
      inIndex: false,
      seriesMode: 'step',
    }),

    // =========================================================================
    // 05 · GİYİM VE AYAKKABI (Doğrudan Web TÜFE geçmiş serisi + 5 aylık alt grup)
    // =========================================================================
    makeItem({
      id: 'webtufe_giyim_ayakkabi',
      groupId: 'giyim',
      name: 'Web TÜFE · Giyim ve Ayakkabı Endeksi (Erkek/Kadın Giyim & Ayakkabı)',
      shortName: 'Web TÜFE Giyim ve Ayakkabı (23 Ay Kesin)',
      unit: 'Endeks (2023=100)',
      sourceLabel: 'webtufe.com (TÜİK 2023–24 geri zincir)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 100,
      inIndex: true,
      seriesMode: 'webtufe_apparel_chain',
      confidence: 'webtufe',
      observations: webtufeJson.webtufe_monthly.map((row) => ({
        date: `${row.period}-24`,
        price: Number(WEB_TUFE_APPAREL_INDEX[row.period].toFixed(2)),
        confidence: 'webtufe',
        source: 'webtufe.com',
        note:
          row.apparel_wt_yoy !== null
            ? `Web TÜFE Giyim Aylık %${row.apparel_wt_mom?.toFixed(2)} · Yıllık %${row.apparel_wt_yoy.toFixed(2)}`
            : `Web TÜFE Giyim Aylık %${row.apparel_wt_mom?.toFixed(2)}`,
      })),
    }),
    ...makeWebTufeSubgroupItems({
      subgroups: WEBTUFE_APPAREL_SUBGROUPS_MONTHLY,
      groupId: 'giyim',
      idPrefix: 'webtufe_giyim_',
      namePrefix: 'Web TÜFE Giyim Alt Grubu',
      shortNamePrefix: 'Web TÜFE Giyim',
      sourceLabel: 'webtufe.com (TÜİK Giyim Alt Grupları, aylık)',
    }),

    // =========================================================================
    // 07 · BİLGİ VE İLETİŞİM (Öğrenci Mobil Paketleri: GNÇ, FreeZone, Selfy + TurkNet + BTK)
    // =========================================================================
    fromRaw('bilgi_iletisim_ogrenci', 'turkcell_gnc_20gb', {
      groupId: 'bilgi_iletisim',
      shortName: 'Turkcell GNÇ 20 GB Öğrenci Paketi',
      unit: '₺/ay',
      sourceLabel: 'Turkcell GNÇ (12 Ay Taahhütlü)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 25,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('bilgi_iletisim_ogrenci', 'vodafone_freezone_genclik', {
      groupId: 'bilgi_iletisim',
      shortName: 'Vodafone FreeZone Genç 10–20 GB',
      unit: '₺/ay',
      sourceLabel: 'Vodafone FreeZone (Taahhütlü)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 25,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('bilgi_iletisim_ogrenci', 'tt_selfy_genclik', {
      groupId: 'bilgi_iletisim',
      shortName: 'Türk Telekom Selfy Genç 20–30 GB',
      unit: '₺/ay',
      sourceLabel: 'Türk Telekom Selfy (Taahhütlü)',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 20,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('bilgi_iletisim_ogrenci', 'turknet_ozgur_iletisim', {
      groupId: 'bilgi_iletisim',
      shortName: 'TurkNet Özgür İletişim (Ev/Yurt İnterneti)',
      unit: '₺/ay',
      sourceLabel: 'TurkNet Tek Fiyat Resmi',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 15,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('bilgi_iletisim_ogrenci', 'btk_telsiz_kullanim', {
      groupId: 'bilgi_iletisim',
      shortName: 'BTK Telsiz Kullanım Ücreti (TKÜ)',
      unit: '₺/ay',
      sourceLabel: 'BTK Resmi Tarife',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 5,
      inIndex: true,
      seriesMode: 'step',
    }),
    makeItem({
      id: 'webtufe_bilgi_iletisim',
      groupId: 'bilgi_iletisim',
      name: 'Web TÜFE · Bilgi ve İletişim Endeksi (Tamamlayıcı)',
      shortName: 'Web TÜFE Bilgi ve İletişim',
      unit: 'Endeks (2023=100)',
      sourceLabel: 'webtufe.com (23 Ay Kesin Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'webtufe_comms_chain',
      confidence: 'webtufe',
      observations: webtufeJson.webtufe_monthly.map((row) => ({
        date: `${row.period}-24`,
        price: Number(WEB_TUFE_COMMS_INDEX[row.period].toFixed(2)),
        confidence: 'webtufe',
        source: 'webtufe.com',
        note:
          row.comms_wt_yoy !== null
            ? `Web TÜFE İletişim Aylık %${row.comms_wt_mom?.toFixed(2)} · Yıllık %${row.comms_wt_yoy.toFixed(2)}`
            : `Web TÜFE İletişim Aylık %${row.comms_wt_mom?.toFixed(2)}`,
      })),
    }),

    // =========================================================================
    // 08 · ALKOLLÜ İÇECEKLER VE TÜTÜN (Sigara, Bira 50cl, Yeni Rakı 70cl + Web TÜFE)
    // =========================================================================
    fromRaw('alkol_ve_tutun', 'sigara_orta_segment', {
      groupId: 'alkol_tutun',
      shortName: 'Sigara Paketi (PM / JTI / BAT Orta Segment)',
      unit: '₺/paket',
      sourceLabel: 'TBYD / Resmi ÖTV Zam Listeleri',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 55,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('alkol_ve_tutun', 'bira_50cl_efes_tuborg', {
      groupId: 'alkol_tutun',
      shortName: 'Bira 50 cl (Efes Pilsen & Tuborg Gold)',
      unit: '₺/50cl',
      sourceLabel: 'Anadolu Efes / Türk Tuborg Resmi',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 25,
      inIndex: true,
      seriesMode: 'step',
    }),
    fromRaw('alkol_ve_tutun', 'raki_70cl_yeni_raki', {
      groupId: 'alkol_tutun',
      shortName: 'Yeni Rakı 70 cl (Klasik / 1937)',
      unit: '₺/70cl',
      sourceLabel: 'Mey Diageo Resmi ÖTV Listesi',
      dataOrigin: 'ankara_resmi',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'step',
    }),
    makeItem({
      id: 'webtufe_alkol_tutun',
      groupId: 'alkol_tutun',
      name: 'Web TÜFE · Alkollü İçecekler ve Tütün Endeksi',
      shortName: 'Web TÜFE Alkol-Tütün (Tamamlayıcı)',
      unit: 'Endeks (2023=100)',
      sourceLabel: 'webtufe.com (23 Ay Kesin Seri)',
      dataOrigin: 'webtufe',
      intraGroupWeight: 10,
      inIndex: true,
      seriesMode: 'webtufe_alctob_chain',
      confidence: 'webtufe',
      observations: webtufeJson.webtufe_monthly.map((row) => ({
        date: `${row.period}-24`,
        price: Number(WEB_TUFE_ALCTOB_INDEX[row.period].toFixed(2)),
        confidence: 'webtufe',
        source: 'webtufe.com',
        note:
          row.alctob_wt_yoy !== null
            ? `Web TÜFE Alkol-Tütün Aylık %${row.alctob_wt_mom?.toFixed(2)} · Yıllık %${row.alctob_wt_yoy.toFixed(2)}`
            : `Web TÜFE Alkol-Tütün Aylık %${row.alctob_wt_mom?.toFixed(2)}`,
      })),
    }),
    ...makeWebTufeSubgroupItems({
      subgroups: WEBTUFE_ALCTOB_SUBGROUPS_MONTHLY,
      groupId: 'alkol_tutun',
      idPrefix: 'webtufe_alkol_',
      namePrefix: 'Web TÜFE Alkol-Tütün Alt Grubu',
      shortNamePrefix: 'Web TÜFE Alkol',
      sourceLabel: 'webtufe.com (TÜİK Alkol-Tütün Alt Grupları, aylık)',
    }),
  ];
}

const GROUP_CONFIG: Array<{
  id: GroupId;
  code: string;
  name: string;
  shortName: string;
  tuikGroupName: string;
  color: string;
  description: string;
  tuik2026OriginalWeight: number;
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
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.gida_alkolsuz, // 24.44
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.gida, // 17.93 (Cengiz & Saruç, 2023)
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
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.ulastirma, // 16.62
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.ulastirma, // 9.95 (Cengiz & Saruç, 2023)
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
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.konut, // 11.40
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.barinma, // 29.46 (Cengiz & Saruç, 2023)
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
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.lokanta_konaklama, // 11.13
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.yemekhane_kafe, // 15.96 (Cengiz & Saruç, 2023)
  },
  {
    id: 'giyim',
    code: '05',
    name: 'Giyim ve Ayakkabı',
    shortName: 'Giyim & Ayakkabı',
    tuikGroupName: 'Giyim ve ayakkabı',
    color: '#38BDF8',
    description:
      'Kampüste giyim mağazası bulunmadığından doğrudan webtufe.com Giyim ve Ayakkabı serisi (Şub 2025 – Ara 2026), TÜİK 2023–2024 resmi geri zinciri ve 5 giyim alt grubunun aylık Web TÜFE endeksleri kullanılır.',
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.giyim_ayakkabi, // 7.90
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.giyim, // 10.29 (Cengiz & Saruç, 2023)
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
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.eglence_spor_kultur, // 4.34
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.spor_kultur, // 2.52 (Cengiz & Saruç, 2023)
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
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.bilgi_iletisim, // 3.10
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.bilgi_iletisim, // 2.87 (Cengiz & Saruç, 2023)
  },
  {
    id: 'alkol_tutun',
    code: '08',
    name: 'Alkollü İçecekler ve Tütün',
    shortName: 'Alkol & Tütün',
    tuikGroupName: 'Alkollü içecekler ve tütün',
    color: '#FB923C',
    description:
      'Philip Morris / JTI / BAT sigara, 50 cl Efes Pilsen & Tuborg Gold bira ve 70 cl Yeni Rakı resmi ÖTV zam tarihçeleri; Web TÜFE Alkol-Tütün serisi ve 4 alkol-tütün alt grubunun aylık endeksleri.',
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.alkol_tutun, // 2.75
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.alkol_tutun, // 6.01 (Cengiz & Saruç, 2023)
  },
  {
    id: 'egitim_kampus',
    code: '09',
    name: 'Eğitim ve Kampüs Hizmetleri',
    shortName: 'Eğitim',
    tuikGroupName: 'Eğitim hizmetleri',
    color: '#A19A96',
    description:
      'Resmî Gazete 2022–2026 devlet üniversitesi katkı payı kararları, Hacettepe Sosyal Bilimler Enstitüsü 2023–2026 tezsiz yüksek lisans kredi/paket tarifeleri, HÜ-TÖMER ve ÖSYM KPSS, ALES, YDS, YKS resmî sınav ücretleri (2023–2026 kılavuzları).',
    tuik2026OriginalWeight: webtufeJson.tuik_2026_weights.egitim, // 2.02
    studentBudgetWeight: CALIBRATION_WEIGHT_BY_GROUP.egitim_kampus, // 5.01 (Cengiz & Saruç, 2023)
  },
];

const COVERED_TUIK_SUM = GROUP_CONFIG.reduce((acc, g) => acc + g.tuik2026OriginalWeight, 0);

/**
 * Determines whether a tracked series has enough dated observations to appear
 * publicly on the website.
 *
 * - Indexed series (`inIndex: true`) are always shown.
 * - Non-indexed / 2026-baseline series remain hidden while they only hold a
 *   single baseline snapshot, and automatically appear once a subsequent dated
 *   price observation is recorded in `data/prices.json`.
 */
export function isVisibleSeries(
  item: Pick<TrackedItem, 'inIndex' | 'observations'>
): boolean {
  if (item.inIndex) return true;
  if (item.observations.length < 2) return false;
  const distinctDates = new Set(item.observations.map((o) => o.date));
  return distinctDates.size >= 2;
}

const ALL_ITEMS_CACHE = buildAllItems();
const VISIBLE_ITEMS_CACHE = ALL_ITEMS_CACHE.filter(isVisibleSeries);

export function computeIndexReport(weightProfile: WeightProfileId = 'student_budget'): IndexReport {
  const groups: ExpenditureGroup[] = GROUP_CONFIG.map((cfg) => {
    const items = VISIBLE_ITEMS_CACHE.filter((i) => i.groupId === cfg.id);
    const indexedItems = items.filter((i) => i.inIndex && i.intraGroupWeight > 0);
    const totalIntraWeight = indexedItems.reduce((s, i) => s + i.intraGroupWeight, 0);

    const monthlyIndex: Record<string, number> = {};
    const monthlyMoM: Record<string, number | null> = {};
    const monthlyYoY: Record<string, number | null> = {};

    for (let t = 0; t < PERIODS.length; t++) {
      const p = PERIODS[t];
      // Weighted Laspeyres index for the expenditure group (2023-01 = 100)
      let weightedSum = 0;
      for (const item of indexedItems) {
        weightedSum += (item.intraGroupWeight / totalIntraWeight) * item.monthlyIndex[p];
      }
      monthlyIndex[p] = weightedSum;

      if (t > 0) {
        const prevP = PERIODS[t - 1];
        monthlyMoM[p] = ((monthlyIndex[p] / monthlyIndex[prevP]) - 1) * 100;
      } else {
        monthlyMoM[p] = null;
      }

      if (t >= 12) {
        const prevY = PERIODS[t - 12];
        monthlyYoY[p] = ((monthlyIndex[p] / monthlyIndex[prevY]) - 1) * 100;
      } else {
        monthlyYoY[p] = null;
      }
    }

    const latestPeriod = PERIODS[PERIODS.length - 1];
    return {
      ...cfg,
      tuik2026NormalizedWeight: Number(
        ((cfg.tuik2026OriginalWeight / COVERED_TUIK_SUM) * 100).toFixed(2)
      ),
      items,
      monthlyIndex,
      monthlyMoM,
      monthlyYoY,
      latestIndex: monthlyIndex[latestPeriod],
      latestMoM: monthlyMoM[latestPeriod],
      latestYoY: monthlyYoY[latestPeriod],
      threeYearChange: ((monthlyIndex[latestPeriod] / monthlyIndex['2023-12']) - 1) * 100,
    };
  });

  const getGroupWeight = (g: ExpenditureGroup): number =>
    weightProfile === 'tuik_2026' ? g.tuik2026NormalizedWeight : g.studentBudgetWeight;

  const weightTotal = groups.reduce((acc, g) => acc + getGroupWeight(g), 0);

  // Build Headline Timeline
  const rawHeadlineIndex: Record<string, number> = {};
  for (const p of PERIODS) {
    let sum = 0;
    for (const g of groups) {
      sum += (getGroupWeight(g) / weightTotal) * g.monthlyIndex[p];
    }
    rawHeadlineIndex[p] = sum;
  }

  const base2025Val = rawHeadlineIndex[WT_BASE_PERIOD];

  const timeline: HeadlinePoint[] = PERIODS.map((p, t) => {
    const idx2023 = rawHeadlineIndex[p];
    const idx2025 = p >= WT_BASE_PERIOD ? (idx2023 / base2025Val) * 100 : null;
    const mom = t > 0 ? ((idx2023 / rawHeadlineIndex[PERIODS[t - 1]]) - 1) * 100 : null;
    const yoy = t >= 12 ? ((idx2023 / rawHeadlineIndex[PERIODS[t - 12]]) - 1) * 100 : null;

    const groupIndices = {} as Record<GroupId, number>;
    const groupYoY = {} as Record<GroupId, number | null>;
    const groupMoM = {} as Record<GroupId, number | null>;
    const groupYoYContrib = {} as Record<GroupId, number | null>;

    for (const g of groups) {
      groupIndices[g.id] = g.monthlyIndex[p];
      groupYoY[g.id] = g.monthlyYoY[p];
      groupMoM[g.id] = g.monthlyMoM[p];

      if (t >= 12) {
        const prevY = PERIODS[t - 12];
        const w = getGroupWeight(g) / weightTotal;
        // Exact Laspeyres additive contribution to headline YoY inflation (sums exactly to headline YoY!)
        groupYoYContrib[g.id] =
          (w * (g.monthlyIndex[p] - g.monthlyIndex[prevY]) / rawHeadlineIndex[prevY]) * 100;
      } else {
        groupYoYContrib[g.id] = null;
      }
    }

    const wtRow = webtufeMap.get(p);
    return {
      period: p,
      label: formatPeriodShort(p),
      index2023: Number(idx2023.toFixed(2)),
      index2025: idx2025 !== null ? Number(idx2025.toFixed(2)) : null,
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

  const totalObservationCount = VISIBLE_ITEMS_CACHE.reduce(
    (acc, item) => acc + item.observations.length,
    0
  );

  const latestWtRow = [...webtufeJson.webtufe_monthly]
    .filter((r) => r.wt_mom !== null && r.wt_mom !== undefined)
    .sort((a, b) => a.period.localeCompare(b.period))
    .at(-1);

  return {
    periods: PERIODS,
    latestPeriod: LATEST_PERIOD,
    previousYearPeriod: PREV_YEAR_PERIOD,
    lastDataUpdated: LAST_DATA_UPDATED,
    latestWebTufePeriod: latestWtRow?.period ?? LATEST_PERIOD,
    latestWebTufeIsPrelim: Boolean((latestWtRow as { prelim?: boolean } | undefined)?.prelim),
    weightProfile,
    groups,
    timeline,
    latestHeadline: timeline[timeline.length - 1],
    previousHeadline: timeline[timeline.length - 2],
    webtufeDec2026Annual: latestWtRow?.wt_yoy ?? 30.78,
    webtufeDec2026Monthly: latestWtRow?.wt_mom ?? 0.60,
    webtufeFoodDec2026Annual: latestWtRow?.food_wt_yoy ?? 33.43,
    webtufeFoodDec2026Monthly: latestWtRow?.food_wt_mom ?? 2.63,
    totalSeriesCount: VISIBLE_ITEMS_CACHE.length,
    indexedSeriesCount: VISIBLE_ITEMS_CACHE.filter((i) => i.inIndex).length,
    pendingBaselineCount: ALL_ITEMS_CACHE.length - VISIBLE_ITEMS_CACHE.length,
    totalObservationCount,
  };
}

export const WEB_TUFE_FOOD_SUBGROUPS_DEC_2026 = webtufeJson.webtufe_food_subgroups_dec_2026;
export const EXCLUDED_TUIK_GROUPS = webtufeJson.tuik_2026_weights.excluded_groups;
export const COVERED_TUIK_WEIGHT_TOTAL = webtufeJson.tuik_2026_weights.covered_total;
