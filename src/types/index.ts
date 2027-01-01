import type { GroupId } from '../../shared/groups';

export type { GroupId };

export type ConfidenceLevel =
  | 'verified'
  | 'webtufe'
  | 'press_reported'
  | 'catalog_archive'
  | 'community_reported'
  | 'community_estimate';

export type WeightProfileId = 'tuik_2026' | 'student_budget';

export interface PriceObservation {
  date: string; // YYYY-MM-DD
  price: number;
  period?: string;
  priceMin?: number;
  priceMax?: number;
  confidence: ConfidenceLevel;
  source?: string;
  note?: string;
}

export interface ItemSeriesPoint {
  period: string; // YYYY-MM (>= 2025-01 for display window)
  label: string;
  price: number;
  index: number | null; // 2025-01 = 100 (or item's first period = 100 for post-2025 series)
}

export interface GroupSeriesPoint {
  period: string; // YYYY-MM (>= 2025-01)
  label: string;
  index: number; // 2025-01 = 100
  mom: number | null;
  yoy: number | null;
}

export interface SubgroupSeriesPoint {
  period: string; // YYYY-MM (>= basePeriod)
  label: string;
  index: number; // basePeriod = 100
  mom: number | null;
  yoy: number | null;
}

export interface ExpenditureSubgroup {
  id: string;
  groupId: GroupId;
  code: string; // e.g. '01.1'
  name: string;
  shortName: string;
  description: string;
  dataOrigin: 'hacettepe' | 'webtufe' | 'ankara_resmi' | 'mixed';
  /** Weight within its parent expenditure group (sums to 100.00 across subgroups of a group) */
  intraGroupWeight: number;
  /** Weight within the active headline basket (student_budget or tuik_2026) */
  headlineWeight: number;
  /** Period anchored at 100.0 ('2025-01' for core subgroups, '2025-12' or earliest available month for Web TÜFE apparel sub-series, '(Y-1)-12' for newly chain-linked subgroups) */
  basePeriod: string;
  /** Display-window monthly index and change series */
  series: SubgroupSeriesPoint[];
  /** Latest index value on basePeriod = 100 base */
  latestIndex: number;
  /**
   * Cumulative % change since `2025-01 = 100` (`Number((latestIndex - 100).toFixed(2))`),
   * or `null` when `basePeriod !== '2025-01'` (e.g. Web TÜFE apparel sub-series starting at `2025-12 = 100`
   * or newly chained subgroups entering in 2027+).
   */
  cumulativeChange: number | null;
  latestMoM: number | null;
  latestYoY: number | null;
  /** Exact additive YoY contribution to headline inflation (null for post-2025-01 external sub-series) */
  headlineYoYContrib: number | null;
  /** Count of underlying raw series aggregated into this subgroup */
  underlyingSeriesCount: number;
}

export interface TrackedItem {
  id: string;
  groupId: GroupId;
  name: string;
  shortName: string;
  unit: string;
  sourceLabel: string;
  dataOrigin: 'hacettepe' | 'webtufe' | 'ankara_resmi';
  /** Weight within its parent expenditure group (sums to 100 within indexed items of a group; 0 for supplementary items) */
  intraGroupWeight: number;
  /** Whether item enters the Laspeyres index */
  inIndex: boolean;
  /** Optional January period (e.g. '2027-01') from which a newly tracked live series enters via annual December chain-linking */
  chainFromPeriod?: string;
  /** Relative intra-group weight used when entering via annual chain-linking from chainFromPeriod onwards */
  chainWeight?: number;
  /**
   * Explicit annual intra-group target weight schedule (e.g. `{ 2025: 32, 2027: 22 }`).
   * Ensures every chained calendar year sums to exact 100 without diluting unaffected subcategories.
   */
  weightsByYear?: Record<number, number>;
  /** 'step' carries last observed tariff forward; 'webtufe_*_chain' uses monthly Web TÜFE group chain; 'interpolated_chain' bridges sparse snapshots with Web TÜFE food MoM */
  seriesMode:
    | 'step'
    | 'webtufe_food_chain'
    | 'webtufe_apparel_chain'
    | 'webtufe_comms_chain'
    | 'webtufe_alctob_chain'
    | 'interpolated_chain'
    | 'snapshot_only';
  confidence: ConfidenceLevel;
  /** Complete historical observations archive (including pre-2025 tariffs) */
  observations: PriceObservation[];
  /** Observations falling within the 2025+ display window */
  displayObservations: PriceObservation[];
  /** Display-window monthly series (period >= 2025-01, 2025-01 = 100 for indexed items; post-2025 series start at their first observed month) */
  series: ItemSeriesPoint[];
  /** Display-window monthly index map (2025-01 = 100, period >= 2025-01) */
  monthlyIndex: Record<string, number>;
  /** Display-window monthly price map (TRY or 2025-01 = 100 index pts, period >= 2025-01) */
  monthlyPrice: Record<string, number>;
  latestPrice: number;
  latestDate: string;
  yoyChange: number | null;
  /** Cumulative % change since 2025-01 (2025-01 = 100 base) for indexed items, or across displayed series for supplementary items */
  cumulativeChange: number | null;
  totalChange: number | null;
}

export interface ExpenditureGroup {
  id: GroupId;
  code: string;
  name: string;
  shortName: string;
  tuikGroupName: string;
  color: string;
  description: string;
  tuik2026OriginalWeight: number; // e.g. 24.44
  tuik2026NormalizedWeight: number; // exact sum = 100.00 across 9 covered groups
  studentBudgetWeight: number; // active survey or Kırklareli 2021-22 proxy (exact sum = 100.00)
  /** Public COICOP / Web TÜFE-style subgroups aggregating the underlying series */
  subgroups: ExpenditureSubgroup[];
  /** Calendar years in which this group executed annual December chain-linking (empty for pure fixed-base Laspeyres groups) */
  chainLinkYears: number[];
  /** Underlying raw price series used internally by the Laspeyres engine */
  items: TrackedItem[];
  /** Display-window series (period >= 2025-01, 2025-01 = 100.0) */
  series: GroupSeriesPoint[];
  /** Display-window monthly index map (period >= 2025-01, 2025-01 = 100.0) */
  monthlyIndex: Record<string, number>;
  monthlyMoM: Record<string, number | null>;
  monthlyYoY: Record<string, number | null>;
  /** Latest index value on 2025-01 = 100 base */
  latestIndex: number;
  /** Cumulative % change on 2025-01 = 100 base (Number((latestIndex - 100).toFixed(2))) */
  cumulativeChange: number;
  latestMoM: number | null;
  latestYoY: number | null;
}

export interface HeadlinePoint {
  period: string; // YYYY-MM (>= 2025-01)
  label: string; // Oca 25
  /** Rebased headline index (2025-01 = 100.0) */
  index: number;
  /** Rebased headline index (2025-01 = 100.0); kept nullable for backward compatibility */
  index2025: number | null;
  mom: number | null;
  yoy: number | null;
  groupIndices: Record<GroupId, number>; // 2025-01 = 100.0
  groupYoY: Record<GroupId, number | null>;
  groupMoM: Record<GroupId, number | null>;
  groupYoYContrib: Record<GroupId, number | null>;
  webtufeIndex2025: number | null;
  tuikIndex2025: number | null;
  webtufeYoY: number | null;
  tuikYoY: number | null;
  webtufeMoM: number | null;
  tuikMoM: number | null;
  webtufeFoodYoY: number | null;
  webtufeFoodMoM: number | null;
  tuikFoodYoY: number | null;
}

export interface WebTufeSubgroup {
  name: string;
  weight: number;
  mom: number;
  yoy: number;
  yoy_contrib: number;
}

export interface ExcludedTuikGroup {
  name: string;
  weight: number;
}

export interface StoredMonthlyCommentaryEntry {
  period: string;
  status: 'finalized' | 'preliminary';
  date?: string | null;
  data_fingerprint?: string | null;
  generated_at_utc?: string | null;
  student_budget?: string;
  tuik_2026?: string;
  highlights?: unknown[];
}

export type PublicExpenditureGroup = Omit<
  ExpenditureGroup,
  'items' | 'monthlyMoM' | 'monthlyYoY'
>;

export interface ReportMetaGroup {
  id: GroupId;
  code: string;
  name: string;
  shortName: string;
  color: string;
  studentBudgetWeight: number;
  tuik2026NormalizedWeight: number;
  tuik2026OriginalWeight: number;
}

export interface ReportMeta {
  schemaVersion: 1;
  latestPeriod: string;
  lastDataUpdated: string;
  weightSource: WeightSourceMeta;
  coveredTuikWeightTotal: number;
  excludedTuikGroups: ExcludedTuikGroup[];
  groups: ReportMetaGroup[];
}

export interface WeightSourceMeta {
  status: 'collecting' | 'active';
  responseCount: number;
  minResponses: number;
  isProxy: boolean;
  shortLabel: string;
  detailLabel: string;
}

export interface DataQualityMetrics {
  /** Share of headline weight backed by direct official / verified / press / catalog observations (%) */
  directObservedWeightPct: number;
  /** Share of headline weight attributable to gap months bridged by Web TÜFE interpolation on sparse retail/cafe series (%) */
  interpolatedWeightPct: number;
  /** Share of headline weight backed by Web TÜFE / indirect index chains (%) */
  proxyWeightPct: number;
  /** Share of headline weight backed by community-reported / estimated observations (%) */
  communityWeightPct: number;
  /** Number of indexed non-chain items with <= 2 direct price observations in the 2025+ display window */
  sparseItemsCount: number;
  /** Number of indexed items whose latest observation exceeds carry-forward staleness thresholds (2 mo market / 12 mo tariff) */
  staleItemsCount: number;
  /** Share of headline weight held by stale carry-forward items (%) */
  staleWeightPct: number;
  /** IDs of indexed items currently flagged as stale carry-forward */
  staleItemIds: string[];
  /** Whether the latest month relies on preliminary (öncü) data */
  isPreliminary: boolean;
}

export interface HeadlineHighlight {
  id: string;
  groupId: GroupId;
  subgroupId?: string;
  kicker: string;
  title: string;
  metric: string;
  detail: string;
}

export interface IndexReport {
  displayStartPeriod: '2025-01';
  displayMonthCount: number;
  periods: string[]; // period >= 2025-01
  latestPeriod: string;
  previousYearPeriod: string;
  lastDataUpdated: string; // YYYY-MM-DD
  /** Calendar years (>= 2027) in which annual December chain-linking admitted newly tracked live series */
  chainLinkYears: number[];
  /** Number of tracked live series staged with `chainFromPeriod` & `chainWeight` for annual December chain-linking */
  stagedChainSeriesCount: number;
  /** Latest headline index on 2025-01 = 100 base */
  latestIndex: number;
  /** Cumulative % change on 2025-01 = 100 base (Number((latestIndex - 100).toFixed(2))) */
  cumulativeChange: number;
  latestWebTufePeriod: string;
  latestWebTufeIsPrelim: boolean;
  latestWebTufeYoY: number | null;
  latestWebTufeMoM: number | null;
  latestWebTufeFoodYoY: number | null;
  latestWebTufeFoodMoM: number | null;
  latestFoodSubgroups: WebTufeSubgroup[];
  weightProfile: WeightProfileId;
  weightSource: WeightSourceMeta;
  dataQuality: DataQualityMetrics;
  headlineHighlights: HeadlineHighlight[];
  groups: ExpenditureGroup[];
  /** Flat list of all public COICOP / Web TÜFE-style subgroups across all 9 main groups */
  allSubgroups: ExpenditureSubgroup[];
  totalSubgroupCount: number;
  allItems: TrackedItem[];
  /** Headline time series for period >= 2025-01 (2025-01 = 100.0) */
  headlineSeries: HeadlinePoint[];
  latestHeadline: HeadlinePoint;
  previousHeadline: HeadlinePoint;
  totalSeriesCount: number;
  indexedSeriesCount: number;
  pendingBaselineCount: number;
  totalObservationCount: number;
  coveredTuikWeightTotal: number;
  excludedTuikGroups: ExcludedTuikGroup[];
  editorialMonthlySummaries?: Record<string, StoredMonthlyCommentaryEntry>;
}

/**
 * Runtime aggregate report consumed by the browser UI.
 * Intentionally excludes raw price series (`allItems`, `group.items`) and raw observations.
 */
export interface PublicIndexReport
  extends Omit<IndexReport, 'groups' | 'allItems' | 'pendingBaselineCount'> {
  groups: PublicExpenditureGroup[];
}

/**
 * Compact precomputed JSON artifact written to `public/data/report-<profile>.json`.
 * Redundant derived fields (`periods`, `allSubgroups`, `latestHeadline`, `previousHeadline`)
 * are omitted on disk and reconstructed deterministically on client hydration.
 */
export interface SerializedPublicIndexReport
  extends Omit<
    PublicIndexReport,
    'periods' | 'allSubgroups' | 'latestHeadline' | 'previousHeadline'
  > {
  schemaVersion: 1;
}
