import editorialCommentaryJson from '../../data/editorial_commentary.json';
import type {
  ExpenditureGroup,
  ExpenditureSubgroup,
  GroupId,
  HeadlineHighlight,
  WeightProfileId,
} from '../types';
import { formatNumber, formatPct } from '../utils/format';
import { isGroupId } from './schemas';

export type CommentaryMetricKind =
  | 'subgroup_mom'
  | 'subgroup_yoy'
  | 'group_mom'
  | 'group_yoy'
  | 'group_cumulative';

export interface StoredHighlightEntry {
  id: string;
  groupId: GroupId;
  subgroupId?: string;
  metricKind: CommentaryMetricKind;
  kicker: string;
  title: string;
}

export interface StoredMonthlySummaryEntry {
  period: string;
  status: 'finalized' | 'preliminary';
  date?: string | null;
  data_fingerprint?: string | null;
  generated_at_utc?: string | null;
  student_budget?: string;
  tuik_2026?: string;
  highlights?: unknown[];
}

export interface EditorialCommentaryDataset {
  schema_version?: number;
  provider?: string;
  model?: string;
  daily_agenda?: {
    date?: string | null;
    period?: string | null;
    data_fingerprint?: string | null;
    generated_at_utc?: string | null;
    highlights?: unknown[];
  };
  monthly_summaries?: Record<string, StoredMonthlySummaryEntry>;
}

const VALID_METRIC_KINDS = new Set<CommentaryMetricKind>([
  'subgroup_mom',
  'subgroup_yoy',
  'group_mom',
  'group_yoy',
  'group_cumulative',
]);

const FORBIDDEN_CURRENCY_RE = /(₺|\bTL\b)/i;

function isMetricKind(val: unknown): val is CommentaryMetricKind {
  return typeof val === 'string' && VALID_METRIC_KINDS.has(val as CommentaryMetricKind);
}

function buildDeterministicMetricAndDetail(
  kind: CommentaryMetricKind,
  group: ExpenditureGroup,
  subgroup: ExpenditureSubgroup | undefined
): { metric: string; detail: string } | null {
  switch (kind) {
    case 'subgroup_mom': {
      if (!subgroup || subgroup.latestMoM === null) return null;
      return {
        metric: `${formatPct(subgroup.latestMoM, 1, true)} aylık`,
        detail: `Alt grup yıllık ${formatPct(subgroup.latestYoY, 1)} · Grup aylık ${formatPct(
          group.latestMoM,
          1,
          true
        )}`,
      };
    }
    case 'subgroup_yoy': {
      if (!subgroup || subgroup.latestYoY === null) return null;
      return {
        metric: `${formatPct(subgroup.latestYoY, 1, true)} alt grup YoY`,
        detail: `Alt grup aylık ${formatPct(subgroup.latestMoM, 1, true)} · Grup yıllık ${formatPct(
          group.latestYoY,
          1
        )}`,
      };
    }
    case 'group_mom': {
      if (group.latestMoM === null) return null;
      return {
        metric: `${formatPct(group.latestMoM, 1, true)} grup aylık`,
        detail: `Grup yıllık ${formatPct(group.latestYoY, 1)} · Oca 2025 = 100 kümülatif ${formatPct(
          group.cumulativeChange,
          1,
          true
        )}`,
      };
    }
    case 'group_yoy': {
      if (group.latestYoY === null) return null;
      return {
        metric: `${formatPct(group.latestYoY, 1, true)} grup YoY`,
        detail: `Grup aylık ${formatPct(group.latestMoM, 1, true)} · Oca 2025 = 100 kümülatif ${formatPct(
          group.cumulativeChange,
          1,
          true
        )}`,
      };
    }
    case 'group_cumulative': {
      return {
        metric: `${formatPct(group.cumulativeChange, 1, true)} kümülatif`,
        detail: `Grup yıllık ${formatPct(group.latestYoY, 1)} · Endeks ${formatNumber(
          group.latestIndex,
          1
        )}`,
      };
    }
  }
}

function hydrateStoredHighlights(
  rawList: unknown[],
  groups: ExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  fallbackHighlights: HeadlineHighlight[]
): HeadlineHighlight[] {
  if (!Array.isArray(rawList) || rawList.length !== 4) {
    return fallbackHighlights;
  }

  const groupById = new Map(groups.map((g) => [g.id, g]));
  const subById = new Map(allSubgroups.map((s) => [s.id, s]));
  const resolved: HeadlineHighlight[] = [];
  const seenIds = new Set<string>();

  for (const raw of rawList) {
    if (!raw || typeof raw !== 'object') return fallbackHighlights;
    const rec = raw as Record<string, unknown>;
    const id = typeof rec.id === 'string' ? rec.id.trim() : '';
    const groupId = rec.groupId;
    const subgroupId =
      typeof rec.subgroupId === 'string' && rec.subgroupId.trim().length > 0
        ? rec.subgroupId.trim()
        : undefined;
    const metricKind = rec.metricKind;
    const kicker = typeof rec.kicker === 'string' ? rec.kicker.trim() : '';
    const title = typeof rec.title === 'string' ? rec.title.trim() : '';

    if (
      !id ||
      seenIds.has(id) ||
      !isGroupId(groupId) ||
      !isMetricKind(metricKind) ||
      kicker.length < 2 ||
      title.length < 16 ||
      FORBIDDEN_CURRENCY_RE.test(kicker) ||
      FORBIDDEN_CURRENCY_RE.test(title)
    ) {
      return fallbackHighlights;
    }

    const group = groupById.get(groupId);
    if (!group) return fallbackHighlights;

    const subgroup = subgroupId ? subById.get(subgroupId) : undefined;
    if (subgroupId && (!subgroup || subgroup.groupId !== groupId)) {
      return fallbackHighlights;
    }

    const computed = buildDeterministicMetricAndDetail(metricKind, group, subgroup);
    if (!computed) return fallbackHighlights;

    seenIds.add(id);
    resolved.push({
      id,
      groupId,
      ...(subgroup ? { subgroupId: subgroup.id } : {}),
      kicker,
      title,
      metric: computed.metric,
      detail: computed.detail,
    });
  }

  return resolved.length === 4 ? resolved : fallbackHighlights;
}

/**
 * Resolves the homepage "Kampüs Fiyat Gündemi" cards from the daily cached AI commentary
 * when it matches the active `latestPeriod` and passes strict runtime checks; otherwise
 * falls back seamlessly to the deterministic highlights.
 *
 * Notice that `metric` and `detail` are ALWAYS computed live from `groups` / `allSubgroups`
 * so switching weight profiles (`student_budget` vs `tuik_2026`) keeps numbers 100% exact.
 */
export function resolveDailyHighlights(
  groups: ExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  latestPeriod: string,
  fallbackHighlights: HeadlineHighlight[],
  dataset: EditorialCommentaryDataset = editorialCommentaryJson as EditorialCommentaryDataset
): HeadlineHighlight[] {
  const agenda = dataset?.daily_agenda;
  if (!agenda || agenda.period !== latestPeriod || !Array.isArray(agenda.highlights)) {
    return fallbackHighlights;
  }
  return hydrateStoredHighlights(agenda.highlights, groups, allSubgroups, fallbackHighlights);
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
  groups: ExpenditureGroup[],
  allSubgroups: ExpenditureSubgroup[],
  fallbackHighlights: HeadlineHighlight[],
  dataset: EditorialCommentaryDataset = editorialCommentaryJson as EditorialCommentaryDataset
): HeadlineHighlight[] {
  const entry = dataset?.monthly_summaries?.[period];
  if (!entry || entry.status !== expectedStatus || !Array.isArray(entry.highlights)) {
    return fallbackHighlights;
  }
  return hydrateStoredHighlights(entry.highlights, groups, allSubgroups, fallbackHighlights);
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
  dataset: EditorialCommentaryDataset = editorialCommentaryJson as EditorialCommentaryDataset
): string {
  const entry = dataset?.monthly_summaries?.[period];
  if (!entry || entry.status !== expectedStatus) {
    return fallbackSummary;
  }
  const candidate = entry[weightProfile];
  if (
    typeof candidate !== 'string' ||
    candidate.trim().length < 60 ||
    candidate.trim().length > 600 ||
    FORBIDDEN_CURRENCY_RE.test(candidate)
  ) {
    return fallbackSummary;
  }
  return candidate.trim();
}
