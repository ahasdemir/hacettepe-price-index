/**
 * Canonical single-source-of-truth survey business contract shared across the
 * frontend (`src/components/SurveyPage.tsx`), Vercel serverless API
 * (`api/survey.ts`), index engine (`src/data/indexEngine.ts`), and calibration
 * metadata (`src/data/academicCalibration.ts`).
 */

import {
  SURVEY_GROUP_CODES,
  SURVEY_GROUP_KEYS,
  type SurveyGroupKey,
} from './groups';
import { normalizeSharesByLargest } from './math.js';
import surveyRules from './survey_rules.json';

export { SURVEY_GROUP_CODES, type SurveyGroupKey };
export const SURVEY_GROUPS: readonly SurveyGroupKey[] = SURVEY_GROUP_KEYS;

export const MIN_TOTAL_TRY: number = surveyRules.MIN_TOTAL_TRY;
export const MAX_TOTAL_TRY: number = surveyRules.MAX_TOTAL_TRY;
export const MIN_ACTIVE_GROUPS: number = surveyRules.MIN_ACTIVE_GROUPS;
export const MIN_SURVEY_RESPONSES: number = surveyRules.MIN_RESPONSES;
export const SHARE_SUM_TOLERANCE: number = surveyRules.SHARE_SUM_TOLERANCE;

export type CampusOption = 'beytepe' | 'sihhiye' | 'diger';
export type HousingOption = 'hu_yurt' | 'kyk' | 'ozel_yurt' | 'ev_kira' | 'aile_yani';
export type DegreeOption = 'lisans' | 'yuksek_lisans' | 'doktora';
export type GradeOption = 'hazirlik' | '1' | '2' | '3' | '4' | '5+' | 'lisansustu';

export const DEMOGRAPHIC_OPTIONS = Object.freeze({
  campus: Object.freeze([...surveyRules.DEMOGRAPHIC_OPTIONS.campus] as CampusOption[]),
  housing: Object.freeze([...surveyRules.DEMOGRAPHIC_OPTIONS.housing] as HousingOption[]),
  degree: Object.freeze([...surveyRules.DEMOGRAPHIC_OPTIONS.degree] as DegreeOption[]),
  grade: Object.freeze([...surveyRules.DEMOGRAPHIC_OPTIONS.grade] as GradeOption[]),
});

export const ALLOWED_CAMPUS: ReadonlySet<string> = new Set(DEMOGRAPHIC_OPTIONS.campus);
export const ALLOWED_HOUSING: ReadonlySet<string> = new Set(DEMOGRAPHIC_OPTIONS.housing);
export const ALLOWED_DEGREE: ReadonlySet<string> = new Set(DEMOGRAPHIC_OPTIONS.degree);
export const ALLOWED_GRADE: ReadonlySet<string> = new Set(DEMOGRAPHIC_OPTIONS.grade);

export const ALLOWED_SURVEY_RESPONSE_KEYS: ReadonlySet<string> = new Set(
  surveyRules.ALLOWED_RESPONSE_KEYS
);
export const ALLOWED_SURVEY_DEMOGRAPHIC_KEYS: ReadonlySet<string> = new Set(
  surveyRules.ALLOWED_DEMOGRAPHIC_KEYS
);

export interface AnonymousDemographics {
  campus: CampusOption | null;
  housing: HousingOption | null;
  degree: DegreeOption | null;
  grade: GradeOption | null;
}

export interface StoredSurveyResponse {
  schema_version: 1;
  id: string;
  submitted_at: string;
  shares: Record<SurveyGroupKey, number>;
  demographics: AnonymousDemographics;
}

export interface NormalizeSurveySharesOptions {
  /**
   * Decimal places for rounded percentage shares:
   * - `1` (default, 0.1% steps) for privacy-minimized API storage (`api/survey.ts`)
   * - `2` (0.01% steps) for live client preview (`SurveyPage.tsx`)
   */
  decimals?: 1 | 2;
  /** Optional custom ordering of survey keys (defaults to canonical `SURVEY_GROUPS`). */
  keys?: readonly SurveyGroupKey[];
}

/**
 * Normalizes monthly TRY expenditure amounts across all 9 survey groups into
 * percentage shares summing to exact 100 (or all zeros if `totalTry <= 0`).
 */
export function normalizeSurveyShares(
  amounts: Readonly<Record<SurveyGroupKey, number>>,
  totalTry: number,
  options: NormalizeSurveySharesOptions = {}
): Record<SurveyGroupKey, number> {
  const { decimals = 1, keys = SURVEY_GROUPS } = options;
  return normalizeSharesByLargest(keys, amounts, totalTry, decimals);
}
