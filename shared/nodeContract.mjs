/**
 * Zero-dependency Node.js 20+ ESM adapter exposing the canonical `shared/`
 * group catalog, survey contract rules, math helpers, and text helpers to
 * standalone pipeline scripts (`scripts/*.mjs`).
 */

import { readFileSync } from 'node:fs';
import {
  normalizeHamiltonRecordTo100,
  normalizeHamiltonTo100,
  normalizeSharesByLargest,
  round2,
  round4,
} from './math.js';
import { slugifyTr } from './text.js';

const rawGroups = JSON.parse(
  readFileSync(new URL('./groups.json', import.meta.url), 'utf8')
);
const rawSurveyRules = JSON.parse(
  readFileSync(new URL('./survey_rules.json', import.meta.url), 'utf8')
);

export const GROUP_DEFINITIONS = Object.freeze(
  rawGroups.groups.map((entry) => Object.freeze({ ...entry }))
);

export const GROUP_IDS = Object.freeze(GROUP_DEFINITIONS.map((g) => g.id));
export const VALID_GROUP_IDS = new Set(GROUP_IDS);

export const SURVEY_GROUPS = Object.freeze(GROUP_DEFINITIONS.map((g) => g.surveyKey));

export const SURVEY_GROUP_CODES = Object.freeze(
  Object.fromEntries(GROUP_DEFINITIONS.map((g) => [g.surveyKey, g.code]))
);

export const WEBTUFE_GROUP_KEYS = Object.freeze(GROUP_DEFINITIONS.map((g) => g.webtufeKey));

export const GROUP_KEY_TO_CANONICAL_GROUP_ID = Object.freeze(
  GROUP_DEFINITIONS.reduce((acc, group) => {
    acc[group.id] = group.id;
    acc[group.surveyKey] = group.id;
    acc[group.webtufeKey] = group.id;
    return acc;
  }, {})
);

export const MIN_TOTAL_TRY = rawSurveyRules.MIN_TOTAL_TRY;
export const MAX_TOTAL_TRY = rawSurveyRules.MAX_TOTAL_TRY;
export const MIN_ACTIVE_GROUPS = rawSurveyRules.MIN_ACTIVE_GROUPS;
export const MIN_SURVEY_RESPONSES = rawSurveyRules.MIN_RESPONSES;
export const SHARE_SUM_TOLERANCE = rawSurveyRules.SHARE_SUM_TOLERANCE;

export const DEMOGRAPHIC_OPTIONS = Object.freeze({
  campus: Object.freeze([...rawSurveyRules.DEMOGRAPHIC_OPTIONS.campus]),
  housing: Object.freeze([...rawSurveyRules.DEMOGRAPHIC_OPTIONS.housing]),
  degree: Object.freeze([...rawSurveyRules.DEMOGRAPHIC_OPTIONS.degree]),
  grade: Object.freeze([...rawSurveyRules.DEMOGRAPHIC_OPTIONS.grade]),
});

export const ALLOWED_SURVEY_RESPONSE_KEYS = new Set(rawSurveyRules.ALLOWED_RESPONSE_KEYS);
export const ALLOWED_SURVEY_DEMOGRAPHIC_KEYS = new Set(rawSurveyRules.ALLOWED_DEMOGRAPHIC_KEYS);

/**
 * Combined immutable survey rules object preserving backwards compatibility
 * for scripts/tests reading `SURVEY_RULES.*`.
 */
export const SURVEY_RULES = Object.freeze({
  ...rawSurveyRules,
  SURVEY_GROUPS,
  SURVEY_GROUP_CODES,
  GROUP_KEY_TO_CANONICAL_GROUP_ID,
  DEMOGRAPHIC_OPTIONS,
});

export {
  normalizeHamiltonRecordTo100,
  normalizeHamiltonTo100,
  normalizeSharesByLargest,
  round2,
  round4,
  slugifyTr,
};
