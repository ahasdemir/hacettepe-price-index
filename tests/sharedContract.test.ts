import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

import webtufeJson from '../data/webtufe_and_weights.json';
import { VALID_GROUP_IDS } from '../scripts/lib/commentary_validator.mjs';
import {
  ALLOWED_SURVEY_DEMOGRAPHIC_KEYS as VALIDATOR_ALLOWED_DEMOGRAPHIC_KEYS,
  ALLOWED_SURVEY_RESPONSE_KEYS as VALIDATOR_ALLOWED_RESPONSE_KEYS,
  SURVEY_GROUPS as VALIDATOR_SURVEY_GROUPS,
  SURVEY_MAX_TOTAL_TRY,
  SURVEY_MIN_ACTIVE_GROUPS,
  SURVEY_MIN_TOTAL_TRY,
  SURVEY_SHARE_SUM_TOLERANCE,
} from '../scripts/validate_data.mjs';
import {
  EXTERNAL_KEY_TO_GROUP_ID,
  GROUP_BY_ID,
  GROUP_COLORS,
  GROUP_DASH_PATTERNS,
  GROUP_DEFINITIONS,
  GROUP_IDS,
  GROUP_ID_TO_SURVEY_KEY,
  GROUP_ID_TO_WEBTUFE_KEY,
  PRINT_GROUP_COLORS,
  PRINT_GROUP_DASH_PATTERNS,
  SURVEY_GROUP_CODES,
  SURVEY_GROUP_KEYS,
  SURVEY_KEY_TO_GROUP_ID,
  WEBTUFE_KEY_TO_GROUP_ID,
  groupCssColor,
  isGroupId,
  isSurveyGroupKey,
  mapExternalWeightsToGroups,
  readRequiredWebTufeGroupWeights,
  toCanonicalGroupId,
  toSurveyGroupKey,
  toWebTufeGroupKey,
} from '../shared/groups';
import {
  normalizeHamiltonRecordTo100,
  normalizeHamiltonTo100,
  normalizeSharesByLargest,
  round2,
  round4,
} from '../shared/math.js';
import * as nodeContract from '../shared/nodeContract.mjs';
import {
  ALLOWED_CAMPUS,
  ALLOWED_DEGREE,
  ALLOWED_GRADE,
  ALLOWED_HOUSING,
  ALLOWED_SURVEY_DEMOGRAPHIC_KEYS,
  ALLOWED_SURVEY_RESPONSE_KEYS,
  DEMOGRAPHIC_OPTIONS,
  MAX_TOTAL_TRY,
  MIN_ACTIVE_GROUPS,
  MIN_SURVEY_RESPONSES,
  MIN_TOTAL_TRY,
  SHARE_SUM_TOLERANCE,
  SURVEY_GROUPS,
  normalizeSurveyShares,
} from '../shared/surveyContract';
import { slugifyTr } from '../shared/text.js';
import {
  ACADEMIC_CALIBRATION_META,
  CALIBRATION_MAPPING,
  CALIBRATION_WEIGHT_BY_GROUP,
  EXCLUDED_CALIBRATION_ITEMS,
  resolveAcademicCalibrationWeights,
} from '../src/data/academicCalibration';
import { computeIndexReport } from '../src/data/indexEngine';
import { normalizeSubgroupWeightsTo100 } from '../src/data/subgroupCatalog';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');

describe('Issue #12 · Shared Canonical Contract & SSOT Invariants', () => {
  describe('Canonical groups & external key adapters', () => {
    it('keeps TS shared/groups, Node shared/nodeContract, and commentary_validator in exact parity', () => {
      expect(GROUP_DEFINITIONS).toHaveLength(9);
      expect(GROUP_IDS).toEqual(nodeContract.GROUP_IDS);
      expect(SURVEY_GROUP_KEYS).toEqual(nodeContract.SURVEY_GROUPS);
      expect(SURVEY_GROUP_CODES).toEqual(nodeContract.SURVEY_GROUP_CODES);
      expect(EXTERNAL_KEY_TO_GROUP_ID).toEqual(nodeContract.GROUP_KEY_TO_CANONICAL_GROUP_ID);
      expect([...VALID_GROUP_IDS]).toEqual([...GROUP_IDS]);

      for (const def of GROUP_DEFINITIONS) {
        expect(GROUP_BY_ID[def.id]).toEqual(def);
        expect(isGroupId(def.id)).toBe(true);
        expect(isSurveyGroupKey(def.surveyKey)).toBe(true);
        expect(toSurveyGroupKey(def.id)).toBe(def.surveyKey);
        expect(toWebTufeGroupKey(def.id)).toBe(def.webtufeKey);
        expect(SURVEY_KEY_TO_GROUP_ID[def.surveyKey]).toBe(def.id);
        expect(WEBTUFE_KEY_TO_GROUP_ID[def.webtufeKey]).toBe(def.id);
        expect(GROUP_ID_TO_SURVEY_KEY[def.id]).toBe(def.surveyKey);
        expect(GROUP_ID_TO_WEBTUFE_KEY[def.id]).toBe(def.webtufeKey);
        expect(toCanonicalGroupId(def.id)).toBe(def.id);
        expect(toCanonicalGroupId(def.surveyKey)).toBe(def.id);
        expect(toCanonicalGroupId(def.webtufeKey)).toBe(def.id);
      }

      expect(isGroupId('unknown')).toBe(false);
      expect(isSurveyGroupKey('egitim_kampus')).toBe(false);
      expect(toCanonicalGroupId('unknown')).toBeUndefined();
    });

    it('synchronizes dark-theme group colors between shared/groups.ts, indexEngine, and src/index.css', async () => {
      const css = await readFile(resolve(REPO_ROOT, 'src/index.css'), 'utf8');
      const report = computeIndexReport('student_budget');

      for (const id of GROUP_IDS) {
        const expectedHex = GROUP_COLORS[id];
        expect(PRINT_GROUP_COLORS[id]).toMatch(/^#[0-9A-F]{6}$/i);
        expect(groupCssColor(id)).toBe(`var(--group-${id}, ${expectedHex})`);

        // Verify dark-theme CSS custom property in :root matches canonical color
        const pattern = new RegExp(`--group-${id}:\\s*(#[0-9A-Fa-f]{6})`);
        const match = css.match(pattern);
        expect(match, `Missing --group-${id} in src/index.css`).not.toBeNull();
        expect(match![1].toUpperCase()).toBe(expectedHex.toUpperCase());

        const reportGroup = report.groups.find((g) => g.id === id);
        expect(reportGroup?.color).toBe(expectedHex);
      }

      // Secondary 5 groups carry dash patterns for both screen and print charts
      expect(Object.keys(GROUP_DASH_PATTERNS).sort()).toEqual([
        'alkol_tutun',
        'bilgi_iletisim',
        'egitim_kampus',
        'giyim',
        'spor_kultur',
      ]);
      expect(Object.keys(PRINT_GROUP_DASH_PATTERNS).sort()).toEqual(
        Object.keys(GROUP_DASH_PATTERNS).sort()
      );
    });

    it('adapts external weight maps safely and rejects missing Web TÜFE keys', () => {
      const mapped = mapExternalWeightsToGroups({
        gida_alkolsuz: 20,
        konut: 30,
        iletisim: 5,
        egitim: 10,
        invalid_key: 15,
        ulastirma: -1,
        giyim: Number.NaN,
      });
      expect(mapped).toEqual({
        gida: 20,
        barinma: 30,
        bilgi_iletisim: 5,
        egitim_kampus: 10,
      });

      expect(() =>
        readRequiredWebTufeGroupWeights(
          { ...webtufeJson.tuik_2026_weights, konut: 0 },
          'tuik_2026_weights'
        )
      ).toThrow(/tuik_2026_weights\.konut/);
    });
  });

  describe('Shared survey contract parity across frontend, API, and scripts', () => {
    it('keeps limits, demographic enums, and allowlists identical across TS and Node scripts', () => {
      expect(SURVEY_GROUPS).toEqual(VALIDATOR_SURVEY_GROUPS);
      expect(MIN_TOTAL_TRY).toBe(SURVEY_MIN_TOTAL_TRY);
      expect(MAX_TOTAL_TRY).toBe(SURVEY_MAX_TOTAL_TRY);
      expect(MIN_ACTIVE_GROUPS).toBe(SURVEY_MIN_ACTIVE_GROUPS);
      expect(SHARE_SUM_TOLERANCE).toBe(SURVEY_SHARE_SUM_TOLERANCE);
      expect(MIN_SURVEY_RESPONSES).toBe(nodeContract.MIN_SURVEY_RESPONSES);

      expect([...ALLOWED_SURVEY_RESPONSE_KEYS]).toEqual([...VALIDATOR_ALLOWED_RESPONSE_KEYS]);
      expect([...ALLOWED_SURVEY_DEMOGRAPHIC_KEYS]).toEqual([
        ...VALIDATOR_ALLOWED_DEMOGRAPHIC_KEYS,
      ]);

      expect([...ALLOWED_CAMPUS]).toEqual([...DEMOGRAPHIC_OPTIONS.campus]);
      expect([...ALLOWED_HOUSING]).toEqual([...DEMOGRAPHIC_OPTIONS.housing]);
      expect([...ALLOWED_DEGREE]).toEqual([...DEMOGRAPHIC_OPTIONS.degree]);
      expect([...ALLOWED_GRADE]).toEqual([...DEMOGRAPHIC_OPTIONS.grade]);
      expect(DEMOGRAPHIC_OPTIONS).toEqual(nodeContract.DEMOGRAPHIC_OPTIONS);
    });

    it('normalizes survey shares to exact 100 at both 1-decimal (API) and 2-decimal (client) precision', () => {
      const zeroShares = normalizeSurveyShares(
        {
          gida: 0,
          ulastirma: 0,
          barinma: 0,
          yemekhane_kafe: 0,
          giyim: 0,
          spor_kultur: 0,
          iletisim: 0,
          alkol_tutun: 0,
          egitim: 0,
        },
        0
      );
      expect(Object.values(zeroShares).every((v) => v === 0)).toBe(true);

      const amounts = {
        gida: 1000,
        ulastirma: 1000,
        barinma: 1000,
        yemekhane_kafe: 0,
        giyim: 0,
        spor_kultur: 0,
        iletisim: 0,
        alkol_tutun: 0,
        egitim: 0,
      };
      const apiShares = normalizeSurveyShares(amounts, 3000, { decimals: 1 });
      const apiSum = Object.values(apiShares).reduce((a, b) => a + b, 0);
      expect(Number(apiSum.toFixed(1))).toBe(100);
      expect(apiShares.gida).toBe(33.4);
      expect(apiShares.ulastirma).toBe(33.3);
      expect(apiShares.barinma).toBe(33.3);

      const clientShares = normalizeSurveyShares(amounts, 3000, { decimals: 2 });
      const clientSum = Object.values(clientShares).reduce((a, b) => a + b, 0);
      expect(Number(clientSum.toFixed(2))).toBe(100);
      expect(clientShares.gida).toBe(33.34);
      expect(clientShares.ulastirma).toBe(33.33);
      expect(clientShares.barinma).toBe(33.33);
    });
  });

  describe('Shared math & Turkish text helpers', () => {
    it('deduplicates Hamilton normalization and handles zero/empty/throw modes', () => {
      expect(round2(1.005 * 10)).toBe(10.05);
      expect(round4(1.23456)).toBe(1.2346);
      expect(normalizeHamiltonTo100([1, 1, 1])).toEqual([33.34, 33.33, 33.33]);
      expect(normalizeSubgroupWeightsTo100([1, 1, 1])).toEqual(normalizeHamiltonTo100([1, 1, 1]));

      const zeroRecord = normalizeHamiltonRecordTo100(['a', 'b'], { a: 0, b: 0 });
      expect(zeroRecord).toEqual({ a: 0, b: 0 });
      expect(() =>
        normalizeHamiltonRecordTo100(['a', 'b'], { a: 0, b: 0 }, { onNonPositive: 'throw' })
      ).toThrow(/non-positive/i);

      expect(normalizeSharesByLargest([], {}, 100)).toEqual({});
    });

    it('slugifies Turkish strings consistently', () => {
      expect(slugifyTr('Kadın ve kız çocuk giysileri')).toBe('kadin_ve_kiz_cocuk_giysileri');
      expect(slugifyTr('İçkiler, Şarap & Öğrenci — Ücretleri!')).toBe(
        'ickiler_sarap_ogrenci_ucretleri'
      );
      expect(slugifyTr('  Çay / Çorba (Sıcak)  ')).toBe('cay_corba_sicak');
    });
  });

  describe('Academic calibration weights derived from data/webtufe_and_weights.json', () => {
    it('derives CALIBRATION_WEIGHT_BY_GROUP, CALIBRATION_MAPPING, meta, and excluded items from webtufe_and_weights.json', () => {
      const jsonBlock = webtufeJson.academic_student_weights;
      const jsonWeights = jsonBlock.normalized_weights as Record<string, number>;

      for (const groupId of GROUP_IDS) {
        const wtKey = GROUP_ID_TO_WEBTUFE_KEY[groupId];
        expect(CALIBRATION_WEIGHT_BY_GROUP[groupId]).toBe(jsonWeights[wtKey]);
      }

      for (const row of CALIBRATION_MAPPING) {
        expect(row.normalizedWeight).toBe(CALIBRATION_WEIGHT_BY_GROUP[row.groupId]);
      }

      expect(ACADEMIC_CALIBRATION_META.doi).toBe(jsonBlock.doi);
      expect(ACADEMIC_CALIBRATION_META.sampleSize).toBe(jsonBlock.sample_size);
      expect(ACADEMIC_CALIBRATION_META.coveredSubtotalTry).toBe(jsonBlock.covered_raw_try);
      expect(ACADEMIC_CALIBRATION_META.sumOfItemsTry).toBe(jsonBlock.total_items_try);
      expect(ACADEMIC_CALIBRATION_META.coveredSharePct).toBe(jsonBlock.covered_share_pct);
      expect(ACADEMIC_CALIBRATION_META.tuikCoveredSharePct).toBe(
        webtufeJson.tuik_2026_weights.covered_total
      );
      expect(ACADEMIC_CALIBRATION_META.coveredGroupCount).toBe(GROUP_IDS.length);
      expect(ACADEMIC_CALIBRATION_META.minHacettepeSurveyResponses).toBe(MIN_SURVEY_RESPONSES);

      expect(EXCLUDED_CALIBRATION_ITEMS).toHaveLength(jsonBlock.excluded_items.length);
      jsonBlock.excluded_items.forEach((rawItem, idx) => {
        expect(EXCLUDED_CALIBRATION_ITEMS[idx].rawTry).toBe(rawItem.raw_try);
        expect(EXCLUDED_CALIBRATION_ITEMS[idx].rawSharePct).toBe(rawItem.raw_share_pct);
      });
    });

    it('propagates updated academic_student_weights.normalized_weights directly into computeIndexReport (no silent drift)', () => {
      const customWebTufe = structuredClone(webtufeJson);
      customWebTufe.academic_student_weights.normalized_weights = {
        gida_alkolsuz: 25,
        ulastirma: 10,
        konut: 25,
        lokanta_konaklama: 15,
        giyim_ayakkabi: 8,
        eglence_spor_kultur: 4,
        bilgi_iletisim: 3,
        alkol_tutun: 5,
        egitim: 5,
      };

      const resolved = resolveAcademicCalibrationWeights(customWebTufe);
      expect(resolved.gida).toBe(25);
      expect(resolved.barinma).toBe(25);

      const report = computeIndexReport('student_budget', {
        webtufeDataset: customWebTufe,
        surveyWeightsDataset: {
          schema_version: 1,
          response_count: 5,
          min_responses: 50,
          status: 'collecting',
          weights: null,
        },
      });
      const gidaGroup = report.groups.find((g) => g.id === 'gida')!;
      const barinmaGroup = report.groups.find((g) => g.id === 'barinma')!;
      expect(gidaGroup.studentBudgetWeight).toBe(25);
      expect(barinmaGroup.studentBudgetWeight).toBe(25);
    });
  });
});
