import editorialCommentaryJson from '../../data/editorial_commentary.json';
import type {
  ExpenditureSubgroup,
  HeadlineHighlight,
  PublicExpenditureGroup,
  StoredMonthlyCommentaryEntry,
  WeightProfileId,
} from '../types';
import {
  resolveDailyHighlightsFromDataset,
  resolveMonthlyExecutiveSummaryFromDataset,
  resolveMonthlyHighlightsFromDataset,
  type CommentaryMetricKind,
  type EditorialCommentaryDataset,
  type StoredHighlightEntry,
  type StoredMonthlySummaryEntry,
} from './editorialCommentaryResolvers';

export type {
  CommentaryMetricKind,
  EditorialCommentaryDataset,
  StoredHighlightEntry,
  StoredMonthlySummaryEntry,
};

const DEFAULT_DATASET = editorialCommentaryJson as EditorialCommentaryDataset;

/**
 * Resolves the homepage "Kampüs Fiyat Gündemi" cards from the daily cached AI commentary
 * when it matches the active `latestPeriod` and passes strict runtime checks; otherwise
 * falls back seamlessly to the deterministic highlights.
 *
 * Notice that `metric` and `detail` are ALWAYS computed live from `groups` / `allSubgroups`
 * so switching weight profiles (`student_budget` vs `tuik_2026`) keeps numbers 100% exact.
 */
export function resolveDailyHighlights(
  groups: PublicExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  latestPeriod: string,
  fallbackHighlights: HeadlineHighlight[],
  dataset: EditorialCommentaryDataset = DEFAULT_DATASET
): HeadlineHighlight[] {
  return resolveDailyHighlightsFromDataset(
    groups,
    allSubgroups,
    latestPeriod,
    fallbackHighlights,
    dataset
  );
}

/**
 * Resolves the 4 period-specific editorial highlights stored for a monthly report
 * (`/rapor/YYYY-MM` and point-in-time `EditorialPrintReport` PDFs) when the stored entry
 * matches `period` and `expectedStatus`; otherwise falls back to point-in-time deterministic
 * highlights for that exact month.
 */
export function resolveMonthlyHighlights(
  period: string,
  expectedStatus: 'finalized' | 'preliminary',
  groups: PublicExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  fallbackHighlights: HeadlineHighlight[],
  dataset: EditorialCommentaryDataset = DEFAULT_DATASET
): HeadlineHighlight[] {
  return resolveMonthlyHighlightsFromDataset(
    period,
    expectedStatus,
    groups,
    allSubgroups,
    fallbackHighlights,
    dataset
  );
}

/**
 * Resolves the AI-authored monthly executive summary for `/rapor/YYYY-MM` when a valid
 * entry matching the requested `period` and `status` exists; otherwise falls back to
 * the deterministic summary.
 */
export function resolveMonthlyExecutiveSummary(
  period: string,
  weightProfile: WeightProfileId,
  expectedStatus: 'finalized' | 'preliminary',
  fallbackSummary: string,
  dataset: EditorialCommentaryDataset = DEFAULT_DATASET
): string {
  return resolveMonthlyExecutiveSummaryFromDataset(
    period,
    weightProfile,
    expectedStatus,
    fallbackSummary,
    dataset
  );
}

/**
 * Returns a profile-scoped subset of stored monthly summaries to embed in precomputed
 * public reports, avoiding static bundling of `data/editorial_commentary.json` in client chunks.
 */
export function getEditorialMonthlySummariesForProfile(
  weightProfile: WeightProfileId,
  dataset: EditorialCommentaryDataset = DEFAULT_DATASET
): Record<string, StoredMonthlyCommentaryEntry> | undefined {
  const summaries = dataset?.monthly_summaries;
  if (!summaries || typeof summaries !== 'object') return undefined;

  const out: Record<string, StoredMonthlyCommentaryEntry> = {};
  for (const [period, entry] of Object.entries(summaries)) {
    if (!entry || typeof entry !== 'object') continue;
    const summaryText = entry[weightProfile];
    const trimmed: StoredMonthlyCommentaryEntry = {
      period: typeof entry.period === 'string' ? entry.period : period,
      status: entry.status === 'preliminary' ? 'preliminary' : 'finalized',
    };
    if (typeof summaryText === 'string' && summaryText.trim().length > 0) {
      trimmed[weightProfile] = summaryText;
    }
    if (Array.isArray(entry.highlights) && entry.highlights.length > 0) {
      trimmed.highlights = entry.highlights;
    }
    out[period] = trimmed;
  }

  return Object.keys(out).length > 0 ? out : undefined;
}
