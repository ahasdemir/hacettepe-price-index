/**
 * Canonical single-source-of-truth definition for the 9 covered COICOP-2018
 * expenditure groups, their external key adapters (survey & Web TÜFE/TÜİK),
 * and their unified screen/print visual tokens.
 *
 * Raw catalog data lives in `shared/groups.json` so Node.js `.mjs` scripts
 * and TypeScript (`src/`, `api/`, `tests/`) share one source without drift.
 */

import groupsJson from './groups.json';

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

export type SurveyGroupKey =
  | 'gida'
  | 'ulastirma'
  | 'barinma'
  | 'yemekhane_kafe'
  | 'giyim'
  | 'spor_kultur'
  | 'iletisim'
  | 'alkol_tutun'
  | 'egitim';

export type WebTufeGroupKey =
  | 'gida_alkolsuz'
  | 'ulastirma'
  | 'konut'
  | 'lokanta_konaklama'
  | 'giyim_ayakkabi'
  | 'eglence_spor_kultur'
  | 'bilgi_iletisim'
  | 'alkol_tutun'
  | 'egitim';

export interface GroupDefinition {
  readonly id: GroupId;
  readonly code: string;
  readonly surveyKey: SurveyGroupKey;
  readonly webtufeKey: WebTufeGroupKey;
  readonly name: string;
  readonly shortName: string;
  readonly tuikGroupName: string;
  readonly color: string;
  readonly printColor: string;
  readonly strokeDasharray?: string;
  readonly printStrokeDasharray?: string;
}

export const GROUP_DEFINITIONS: readonly GroupDefinition[] = Object.freeze(
  groupsJson.groups.map((entry) => Object.freeze({ ...entry }) as GroupDefinition)
);

export const GROUP_IDS: readonly GroupId[] = Object.freeze(
  GROUP_DEFINITIONS.map((g) => g.id)
);

export const GROUP_ID_SET: ReadonlySet<string> = new Set(GROUP_IDS);

export const GROUP_BY_ID: Readonly<Record<GroupId, GroupDefinition>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.id, g])) as Record<GroupId, GroupDefinition>
);

export const SURVEY_GROUP_KEYS: readonly SurveyGroupKey[] = Object.freeze(
  GROUP_DEFINITIONS.map((g) => g.surveyKey)
);

export const SURVEY_GROUP_KEY_SET: ReadonlySet<string> = new Set(SURVEY_GROUP_KEYS);

export const SURVEY_GROUP_CODES: Readonly<Record<SurveyGroupKey, string>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.surveyKey, g.code])) as Record<
    SurveyGroupKey,
    string
  >
);

export const GROUP_ID_TO_SURVEY_KEY: Readonly<Record<GroupId, SurveyGroupKey>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.id, g.surveyKey])) as Record<
    GroupId,
    SurveyGroupKey
  >
);

export const SURVEY_KEY_TO_GROUP_ID: Readonly<Record<SurveyGroupKey, GroupId>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.surveyKey, g.id])) as Record<
    SurveyGroupKey,
    GroupId
  >
);

export const GROUP_ID_TO_WEBTUFE_KEY: Readonly<Record<GroupId, WebTufeGroupKey>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.id, g.webtufeKey])) as Record<
    GroupId,
    WebTufeGroupKey
  >
);

export const WEBTUFE_KEY_TO_GROUP_ID: Readonly<Record<WebTufeGroupKey, GroupId>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.webtufeKey, g.id])) as Record<
    WebTufeGroupKey,
    GroupId
  >
);

/**
 * Unified external-key -> canonical `GroupId` lookup covering canonical IDs,
 * survey keys (`iletisim`, `egitim`), and TÜİK/Web TÜFE JSON keys
 * (`gida_alkolsuz`, `konut`, `lokanta_konaklama`, `giyim_ayakkabi`,
 * `eglence_spor_kultur`, `egitim`).
 */
export const EXTERNAL_KEY_TO_GROUP_ID: Readonly<Record<string, GroupId>> = Object.freeze(
  GROUP_DEFINITIONS.reduce<Record<string, GroupId>>((acc, group) => {
    acc[group.id] = group.id;
    acc[group.surveyKey] = group.id;
    acc[group.webtufeKey] = group.id;
    return acc;
  }, {})
);

export const GROUP_COLORS: Readonly<Record<GroupId, string>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.id, g.color])) as Record<GroupId, string>
);

export const PRINT_GROUP_COLORS: Readonly<Record<GroupId, string>> = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.id, g.printColor])) as Record<GroupId, string>
);

export const GROUP_DASH_PATTERNS: Readonly<Partial<Record<GroupId, string>>> = Object.freeze(
  Object.fromEntries(
    GROUP_DEFINITIONS.filter((g) => typeof g.strokeDasharray === 'string').map((g) => [
      g.id,
      g.strokeDasharray as string,
    ])
  ) as Partial<Record<GroupId, string>>
);

export const PRINT_GROUP_DASH_PATTERNS: Readonly<Partial<Record<GroupId, string>>> = Object.freeze(
  Object.fromEntries(
    GROUP_DEFINITIONS.filter((g) => typeof g.printStrokeDasharray === 'string').map((g) => [
      g.id,
      g.printStrokeDasharray as string,
    ])
  ) as Partial<Record<GroupId, string>>
);

export function isGroupId(value: unknown): value is GroupId {
  return typeof value === 'string' && GROUP_ID_SET.has(value);
}

export function isSurveyGroupKey(value: unknown): value is SurveyGroupKey {
  return typeof value === 'string' && SURVEY_GROUP_KEY_SET.has(value);
}

export function toCanonicalGroupId(key: string): GroupId | undefined {
  return EXTERNAL_KEY_TO_GROUP_ID[key];
}

export function toSurveyGroupKey(groupId: GroupId): SurveyGroupKey {
  return GROUP_ID_TO_SURVEY_KEY[groupId];
}

export function toWebTufeGroupKey(groupId: GroupId): WebTufeGroupKey {
  return GROUP_ID_TO_WEBTUFE_KEY[groupId];
}

/**
 * Resolves a CSS custom property reference for a canonical group with its
 * single-source dark-theme hex color as fallback.
 */
export function groupCssColor(id: GroupId, fallbackColor: string = GROUP_COLORS[id]): string {
  return `var(--group-${id}, ${fallbackColor})`;
}

/**
 * Reads all 9 required positive numeric weights from a Web TÜFE / TÜİK-keyed
 * map (`tuik_2026_weights` or `academic_student_weights.normalized_weights`)
 * and adapts them to canonical `GroupId` keys.
 */
export function readRequiredWebTufeGroupWeights(
  raw: Readonly<Record<string, unknown>>,
  sourceLabel: string
): Record<GroupId, number> {
  const result = {} as Record<GroupId, number>;
  for (const group of GROUP_DEFINITIONS) {
    const value = raw[group.webtufeKey];
    if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) {
      throw new Error(`Invalid or missing ${sourceLabel}.${group.webtufeKey}`);
    }
    result[group.id] = value;
  }
  return result;
}

/**
 * Maps an external weight dictionary (survey keys, COICOP/Web TÜFE keys, or
 * canonical `GroupId` keys) into canonical `GroupId` keys, retaining only
 * finite non-negative numbers.
 */
export function mapExternalWeightsToGroups(
  raw: Readonly<Record<string, unknown>>
): Partial<Record<GroupId, number>> {
  const mapped: Partial<Record<GroupId, number>> = {};
  for (const [key, val] of Object.entries(raw)) {
    const gid = toCanonicalGroupId(key);
    if (gid && typeof val === 'number' && Number.isFinite(val) && val >= 0) {
      mapped[gid] = val;
    }
  }
  return mapped;
}
