export type ConfidenceLevel =
  | 'verified'
  | 'webtufe'
  | 'press_reported'
  | 'catalog_archive'
  | 'community_reported'
  | 'community_estimate';

export type WeightProfileId = 'tuik_2026' | 'student_budget';

export type GroupId =
  | 'gida'
  | 'ulastirma'
  | 'barinma'
  | 'yemekhane_kafe'
  | 'giyim'
  | 'spor_kultur'
  | 'bilgi_iletisim'
  | 'alkol_tutun'
  | 'egitim_kampus';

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

export interface TrackedItem {
  id: string;
  groupId: GroupId;
  name: string;
  shortName: string;
  unit: string;
  sourceLabel: string;
  dataOrigin: 'hacettepe' | 'webtufe' | 'ankara_resmi';
  /** Weight within its parent expenditure group (sums to 100 within indexed items of a group; 0 for 2026-baseline-only items) */
  intraGroupWeight: number;
  /** Whether item enters the historical Laspeyres index */
  inIndex: boolean;
  /** 'step' carries last observed tariff forward; 'webtufe_food_chain' uses monthly Web TÜFE food chain; 'interpolated_chain' chains sparse snapshots with Web TÜFE food MoM */
  seriesMode:
    | 'step'
    | 'webtufe_food_chain'
    | 'webtufe_apparel_chain'
    | 'webtufe_comms_chain'
    | 'webtufe_alctob_chain'
    | 'interpolated_chain'
    | 'snapshot_only';
  confidence: ConfidenceLevel;
  observations: PriceObservation[];
  /** Computed monthly index (2023-01 = 100) for indexed items */
  monthlyIndex: Record<string, number>;
  /** Computed monthly price (TRY or index pts) */
  monthlyPrice: Record<string, number>;
  latestPrice: number;
  latestDate: string;
  yoyChange: number | null;
  threeYearChange: number | null;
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
  tuik2026NormalizedWeight: number; // e.g. 34.94 (sum = 100)
  studentBudgetWeight: number; // alternative student budget weight (sum = 100)
  items: TrackedItem[];
  monthlyIndex: Record<string, number>; // 2023-01 = 100
  monthlyMoM: Record<string, number | null>;
  monthlyYoY: Record<string, number | null>;
  latestIndex: number;
  latestMoM: number | null;
  latestYoY: number | null;
  threeYearChange: number;
}

export interface HeadlinePoint {
  period: string; // YYYY-MM
  label: string; // Oca 23
  index2023: number; // 2023-01 = 100
  index2025: number | null; // 2025-01 = 100
  mom: number | null;
  yoy: number | null;
  groupIndices: Record<GroupId, number>;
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

export interface IndexReport {
  periods: string[];
  latestPeriod: string;
  previousYearPeriod: string;
  lastDataUpdated: string; // YYYY-MM-DD
  latestWebTufePeriod: string;
  latestWebTufeIsPrelim: boolean;
  weightProfile: WeightProfileId;
  groups: ExpenditureGroup[];
  timeline: HeadlinePoint[];
  latestHeadline: HeadlinePoint;
  previousHeadline: HeadlinePoint;
  webtufeDec2026Annual: number;
  webtufeDec2026Monthly: number;
  webtufeFoodDec2026Annual: number;
  webtufeFoodDec2026Monthly: number;
  totalSeriesCount: number;
  indexedSeriesCount: number;
  pendingBaselineCount: number;
  totalObservationCount: number;
}
