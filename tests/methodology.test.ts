import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  computeGroupStats,
  computePlutocraticWeights,
  computeTrimmedMean,
  detectSurveyAnomalies,
  getStudentTCritical95,
  normalizeWeightsTo100,
  validateResponse,
} from '../scripts/aggregate_survey_weights.mjs';
import { validateSurveyWeights } from '../scripts/validate_data.mjs';
import { buildOpenDataJsonPayload } from '../src/components/MethodologySection';
import {
  ACADEMIC_CALIBRATION_META,
  SOFTWARE_DATASET_CITATION,
} from '../src/data/academicCalibration';
import {
  buildInternalItemSeries,
  buildWebTufeGroupIndex,
  computeChainLinkedGroupIndex,
  computeIndexReport,
  computeJevonsGeometricMean,
  PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE,
  type ChainLinkItemInput,
} from '../src/data/indexEngine';
import { buildAllItemDefinitions, type WebTufeChainIndices } from '../src/data/itemRegistry';
import type { PriceObservation } from '../src/types';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');
const AGGREGATOR_SCRIPT = resolve(REPO_ROOT, 'scripts/aggregate_survey_weights.mjs');

const tempDirs: string[] = [];
async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

const obs = (date: string, price: number): PriceObservation => ({
  date,
  price,
  confidence: 'verified',
});

describe('Issue #14 · Index Methodology & Accuracy', () => {
  describe('Monthly Jevons geometric mean aggregation', () => {
    it('computes exact log-space Jevons geometric mean and handles edge cases', () => {
      expect(computeJevonsGeometricMean([])).toBe(0);
      expect(computeJevonsGeometricMean([120])).toBe(120);
      // Geometric mean of [154, 139, 179, 189] (real sok_yumurta_30_m Dec 2026 observations)
      const expected = Math.pow(154 * 139 * 179 * 189, 1 / 4);
      expect(computeJevonsGeometricMean([154, 139, 179, 189])).toBeCloseTo(expected, 8);
      // Must be strictly lower than arithmetic mean and last-observation-wins (189)
      expect(computeJevonsGeometricMean([154, 139, 179, 189])).toBeLessThan(189);
    });

    it('uses Jevons geometric mean for multi-observation months in both step and interpolated_chain modes', () => {
      const multiObs = [
        obs('2025-01-05', 100),
        obs('2025-03-02', 100),
        obs('2025-03-10', 120),
        obs('2025-03-25', 144),
      ];
      const expectedMar = Math.pow(100 * 120 * 144, 1 / 3); // exactly 120

      const stepRes = buildInternalItemSeries(multiObs, 'step');
      expect(stepRes.internalPrice['2025-03']).toBeCloseTo(expectedMar, 8);
      expect(stepRes.internalIndex['2025-03']).toBeCloseTo(120, 8);
      // Subsequent unobserved month carries forward the last effective tariff in March (144)
      expect(stepRes.internalPrice['2025-04']).toBeCloseTo(144, 8);

      const interpRes = buildInternalItemSeries(multiObs, 'interpolated_chain', undefined, {
        interpolationMode: 'log_linear',
      });
      expect(interpRes.internalPrice['2025-03']).toBeCloseTo(expectedMar, 8);
      expect(interpRes.internalIndex['2025-03']).toBeCloseTo(120, 8);
    });
  });

  describe('Elimination of backward constant-fill 0% YoY bias', () => {
    it('excludes unobserved late-starting items prior to first observation via dynamic active-weight renormalization', () => {
      const periods = ['2024-01', '2024-06', '2025-01', '2025-06'];
      // Item A (w=50): active throughout, rose +50% YoY (2024-01: 66.67 -> 2025-01: 100, 2024-06: 80 -> 2025-06: 120)
      // Item B (w=50): starts only in 2025-01 (no 2024 observations -> undefined in 2024)
      const items: ChainLinkItemInput[] = [
        {
          id: 'item_early',
          inIndex: true,
          intraGroupWeight: 50,
          internalMonthlyIndex: {
            '2024-01': 66.6666667,
            '2024-06': 80,
            '2025-01': 100,
            '2025-06': 120,
          },
          internalMonthlyPrice: {
            '2024-01': 66.6666667,
            '2024-06': 80,
            '2025-01': 100,
            '2025-06': 120,
          },
        },
        {
          id: 'item_late',
          inIndex: true,
          intraGroupWeight: 50,
          internalMonthlyIndex: {
            '2025-01': 100,
            '2025-06': 120,
          },
          internalMonthlyPrice: {
            '2025-01': 500,
            '2025-06': 600,
          },
        },
      ];

      const res = computeChainLinkedGroupIndex(periods, items);
      // In 2024-01 and 2024-06, only item_early is active -> group index equals item_early (NOT diluted with fake 100!)
      expect(res.indexByPeriod['2024-01']).toBeCloseTo(66.6666667, 5);
      expect(res.indexByPeriod['2024-06']).toBeCloseTo(80, 8);
      // In 2025-01 and 2025-06, both items are active
      expect(res.indexByPeriod['2025-01']).toBeCloseTo(100, 8);
      expect(res.indexByPeriod['2025-06']).toBeCloseTo(120, 8);
      // True YoY in 2025-06 is +50% (120 / 80 - 1), NOT artificially suppressed to +33.3% by backward-fill!
      const yoy202506 = (res.indexByPeriod['2025-06'] / res.indexByPeriod['2024-06'] - 1) * 100;
      expect(yoy202506).toBeCloseTo(50, 6);
    });

    it('chain-links post-2025-01 core entrants onto peer class index without entry jump or aggregation drift', () => {
      const periods = ['2025-01', '2025-06', '2025-07', '2025-12'];
      const items: ChainLinkItemInput[] = [
        {
          id: 'peer_eggs',
          inIndex: true,
          intraGroupWeight: 50,
          internalMonthlyIndex: { '2025-01': 100, '2025-06': 120, '2025-07': 125, '2025-12': 150 },
          internalMonthlyPrice: { '2025-01': 100, '2025-06': 120, '2025-07': 125, '2025-12': 150 },
        },
        {
          id: 'late_milk',
          inIndex: true,
          intraGroupWeight: 50,
          // Enters at 2025-07 (own index = 100 at 2025-07, rises +20% to 120 by 2025-12)
          internalMonthlyIndex: { '2025-07': 100, '2025-12': 120 },
          internalMonthlyPrice: { '2025-07': 35, '2025-12': 42 },
        },
      ];

      const res = computeChainLinkedGroupIndex(periods, items);
      // Zero discontinuity at entry month 2025-07: milk links at peer index 125
      expect(res.indexByPeriod['2025-07']).toBeCloseTo(125, 8);
      // At 2025-12: peer_eggs=150, effective late_milk = 125 * (120/100) = 150 -> group = 150
      expect(res.indexByPeriod['2025-12']).toBeCloseTo(150, 8);

      // Verify live production milk item starts display series cleanly at 2025-07 (never fake price 0)
      const report = computeIndexReport('student_budget');
      const gida = report.groups.find((g) => g.id === 'gida')!;
      const milk = gida.items.find((i) => i.id === 'sok_mis_bakraclik_sut_1l')!;
      expect(milk.series[0].period).toBe('2025-07');
      expect(milk.series[0].price).toBeGreaterThan(0);
      expect(milk.series[0].index).toBe(100);
    });
  });

  describe('Independent log-linear interpolation for campus cafes', () => {
    it('configures coffeelab and coffy with log_linear interpolation decoupled from chains.food', () => {
      const dummyChains: WebTufeChainIndices = {
        food: { '2025-01': 100 },
        apparel: { '2025-01': 100 },
        comms: { '2025-01': 100 },
        alctob: { '2025-01': 100 },
      };
      const defs = buildAllItemDefinitions(dummyChains);
      const coffeelab = defs.find((d) => d.id === 'coffeelab_filtre_kahve')!;
      const coffy = defs.find((d) => d.id === 'coffy_filtre_kahve')!;
      expect(coffeelab.interpolationMode).toBe('log_linear');
      expect(coffy.interpolationMode).toBe('log_linear');
    });

    it('interpolates strictly geometrically between anchors, carries forward flat after last anchor, and ignores chains.food', () => {
      const foodA: Record<string, number> = {};
      const foodB: Record<string, number> = {};
      for (const year of [2023, 2024, 2025, 2026]) {
        for (let m = 1; m <= 12; m++) {
          const p = `${year}-${String(m).padStart(2, '0')}`;
          foodA[p] = 100;
          foodB[p] = 100 * Math.pow(1.08, (year - 2023) * 12 + m); // wild +8%/mo food inflation
        }
      }
      const chainsA: WebTufeChainIndices = { food: foodA, apparel: foodA, comms: foodA, alctob: foodA };
      const chainsB: WebTufeChainIndices = { food: foodB, apparel: foodA, comms: foodA, alctob: foodA };

      const cafeObs = [obs('2025-01-10', 100), obs('2025-05-10', 146.41)]; // exact 1.1^4 = 1.4641 -> +10%/mo
      const resA = buildInternalItemSeries(cafeObs, 'interpolated_chain', chainsA, {
        interpolationMode: 'log_linear',
      });
      const resB = buildInternalItemSeries(cafeObs, 'interpolated_chain', chainsB, {
        interpolationMode: 'log_linear',
      });

      // Completely invariant to chains.food
      expect(resA.internalPrice).toEqual(resB.internalPrice);
      expect(resA.internalIndex).toEqual(resB.internalIndex);

      // Exact geometric steps (+10%/mo) between 2025-01 and 2025-05
      expect(resA.internalPrice['2024-12']).toBeUndefined(); // No backward extrapolation
      expect(resA.internalPrice['2025-01']).toBeCloseTo(100, 6);
      expect(resA.internalPrice['2025-02']).toBeCloseTo(110, 6);
      expect(resA.internalPrice['2025-03']).toBeCloseTo(121, 6);
      expect(resA.internalPrice['2025-04']).toBeCloseTo(133.1, 6);
      expect(resA.internalPrice['2025-05']).toBeCloseTo(146.41, 6);
      // Flat carry-forward after last anchor (zero forward extrapolation)
      expect(resA.internalPrice['2025-06']).toBeCloseTo(146.41, 6);
      expect(resA.internalPrice['2026-12']).toBeCloseTo(146.41, 6);
    });
  });

  describe('Grounded pre-2025-02 Web TÜFE bridge', () => {
    it('aligns 2025-02..2025-12 Web TÜFE apparel YoY exactly with verified official TÜİK YoY without magic Jan 2025 constants', async () => {
      const wtRaw = JSON.parse(
        await readFile(resolve(REPO_ROOT, 'data/webtufe_and_weights.json'), 'utf8')
      );
      const apparelChain = buildWebTufeGroupIndex(
        PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.momField,
        PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.tuikYoYField,
        PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.tuik2023DecYoY,
        PRE_WEBTUFE_TUIK_ANNUAL_BRIDGE.apparel.tuik2024DecYoY
      );

      expect(apparelChain['2025-01']).toBe(100);
      for (const row of wtRaw.webtufe_monthly) {
        if (row.period >= '2025-02' && row.period <= '2025-12' && row.apparel_tuik_yoy !== null) {
          const prevP = `2024-${row.period.slice(5, 7)}`;
          const computedYoY = (apparelChain[row.period] / apparelChain[prevP] - 1) * 100;
          expect(computedYoY).toBeCloseTo(row.apparel_tuik_yoy, 6);
        }
      }

      // Live giyim group 2025-12 YoY must match verified official TÜİK apparel YoY (6.50%), not old 21.52%
      const report = computeIndexReport('student_budget');
      const giyim = report.groups.find((g) => g.id === 'giyim')!;
      const dec2025 = giyim.series.find((pt) => pt.period === '2025-12')!;
      expect(dec2025.yoy).toBeCloseTo(6.5, 2);
    });
  });
});

describe('Issue #21 & Issue #1 Item 4 · Survey Weighting Statistics & Manipulation Guards', () => {
  const makeResp = (
    id: string,
    shares: Record<string, number>,
    totalTry = 15000,
    submittedAt = '2026-12-20T10:00:00Z'
  ) => {
    const res = validateResponse({ id, total_try: totalTry, submitted_at: submittedAt, shares });
    if (!res.ok) throw new Error(res.reason);
    return res;
  };

  it('computes accurate two-tailed 95% Student t critical values across small and large df', () => {
    expect(getStudentTCritical95(0)).toBe(0);
    expect(getStudentTCritical95(1)).toBeCloseTo(12.7062, 4);
    expect(getStudentTCritical95(2)).toBeCloseTo(4.3027, 4);
    expect(getStudentTCritical95(6)).toBeCloseTo(2.4469, 4);
    expect(getStudentTCritical95(10)).toBeCloseTo(2.2281, 4);
    expect(getStudentTCritical95(30)).toBeCloseTo(2.0423, 4);
    // Cornish-Fisher expansion for df > 30: exact t_{0.975, 49} = 2.009575, t_{0.975, 100} = 1.983971
    expect(getStudentTCritical95(49)).toBeCloseTo(2.009575, 5);
    expect(getStudentTCritical95(100)).toBeCloseTo(1.983971, 5);
    // Strictly greater than z = 1.96 for all finite df
    expect(getStudentTCritical95(49)).toBeGreaterThan(1.96);
  });

  it('applies 10% symmetric trimmed mean for n >= 10 to dampen extreme outlier submissions while falling back cleanly for n < 10', () => {
    expect(computeTrimmedMean([10, 20, 30, 40, 100], 0.1, 10)).toEqual({
      mean: 40,
      trimCount: 0,
      effectiveN: 5,
    });

    // 10 observations: 1 extreme low (1) and 1 extreme high (99) trimmed when k = floor(10 * 0.1) = 1
    const sorted = [1, 20, 20, 20, 20, 20, 20, 20, 20, 99];
    const trimmed = computeTrimmedMean(sorted, 0.1, 10);
    expect(trimmed.trimCount).toBe(1);
    expect(trimmed.effectiveN).toBe(8);
    expect(trimmed.mean).toBeCloseTo(20, 8);

    // End-to-end computeGroupStats: 9 normal students (gida=20) + 1 extreme outlier (gida=88)
    const normalShares = {
      gida: 20,
      ulastirma: 10,
      barinma: 30,
      yemekhane_kafe: 15,
      giyim: 8,
      spor_kultur: 3,
      iletisim: 4,
      alkol_tutun: 5,
      egitim: 5,
    };
    const extremeOutlierShares = {
      gida: 88,
      ulastirma: 1,
      barinma: 5,
      yemekhane_kafe: 1,
      giyim: 1,
      spor_kultur: 1,
      iletisim: 1,
      alkol_tutun: 1,
      egitim: 1,
    };
    const responses = [
      ...Array.from({ length: 9 }, (_, i) =>
        makeResp(`norm-${i}`, normalShares, 12000, `2026-12-${String(10 + i).padStart(2, '0')}T10:00:00Z`)
      ),
      makeResp('outlier-1', extremeOutlierShares, 12000, '2026-12-20T10:00:00Z'),
    ];

    const stats = computeGroupStats(responses);
    // Raw mean is dragged up to (9*20 + 88)/10 = 26.8, while 10% trimmed mean stays exactly 20.0!
    expect(stats.uncertainty.gida.raw_mean).toBeCloseTo(26.8, 2);
    expect(stats.uncertainty.gida.mean).toBeCloseTo(20.0, 2);
    expect(stats.estimatorMeta.estimator).toBe('trimmed_mean_10pct');
    expect(stats.estimatorMeta.df).toBe(7); // n - 2k - 1 = 10 - 2 - 1 = 7
    expect(stats.estimatorMeta.t_critical).toBeCloseTo(2.3646, 4);
  });

  it('rounds weights to exact 100.00 via Hamilton largest-remainder and computes plutocratic comparison weights', () => {
    const equalNine = {
      gida: 11.111,
      ulastirma: 11.111,
      barinma: 11.111,
      yemekhane_kafe: 11.111,
      giyim: 11.111,
      spor_kultur: 11.111,
      iletisim: 11.111,
      alkol_tutun: 11.111,
      egitim: 11.112,
    };
    const normalized = normalizeWeightsTo100(equalNine);
    const sum = Object.values(normalized).reduce((a, b) => a + b, 0);
    expect(Number(sum.toFixed(2))).toBe(100);

    // Plutocratic vs democratic divergence: 1 low-budget dorm student vs 1 high-budget renter
    const dormStudent = makeResp(
      'dorm',
      { gida: 35, ulastirma: 10, barinma: 10, yemekhane_kafe: 20, giyim: 8, spor_kultur: 4, iletisim: 5, alkol_tutun: 4, egitim: 4 },
      5000
    );
    const richRenter = makeResp(
      'renter',
      { gida: 15, ulastirma: 5, barinma: 55, yemekhane_kafe: 10, giyim: 5, spor_kultur: 3, iletisim: 2, alkol_tutun: 3, egitim: 2 },
      45000
    );
    const demo = computeGroupStats([dormStudent, richRenter]).normalizedWeights;
    const pluto = computePlutocraticWeights([dormStudent, richRenter])!;
    // Democratic barinma average = (10 + 55)/2 = 32.5%; plutocratic = (500 + 24750)/50000 = 50.5%
    expect(demo.barinma).toBeCloseTo(32.5, 1);
    expect(pluto.barinma).toBeCloseTo(50.5, 1);
    expect(Object.values(pluto).reduce((a, b) => a + b, 0)).toBeCloseTo(100, 2);
  });

  it('detects coordinated burst / duplicate-profile manipulation and holds auto-activation in CLI while remaining schema-valid', async () => {
    const dir = await makeTempDir('hpi-survey-anomaly-');
    const responsesDir = join(dir, 'responses');
    const outputPath = join(dir, 'weights.json');
    await mkdir(responsesDir, { recursive: true });

    // 6 identical extreme-profile bot submissions arriving in the same hour + 4 organic responses
    const botShares = {
      gida: 90,
      ulastirma: 2,
      barinma: 2,
      yemekhane_kafe: 1,
      giyim: 1,
      spor_kultur: 1,
      iletisim: 1,
      alkol_tutun: 1,
      egitim: 1,
    };
    const organicShares = (shift: number) => ({
      gida: 20 + shift,
      ulastirma: 10,
      barinma: 30 - shift,
      yemekhane_kafe: 15,
      giyim: 8,
      spor_kultur: 4,
      iletisim: 4,
      alkol_tutun: 4,
      egitim: 5,
    });

    const allPayloads = [
      ...Array.from({ length: 6 }, (_, i) => ({
        id: `bot-${i}`,
        submitted_at: '2026-12-20T14:00:00Z',
        total_try: 10000,
        shares: botShares,
      })),
      ...Array.from({ length: 4 }, (_, i) => ({
        id: `org-${i}`,
        submitted_at: `2026-12-${String(12 + i).padStart(2, '0')}T09:00:00Z`,
        total_try: 14000,
        shares: organicShares(i),
      })),
    ];

    const anomalyCheck = detectSurveyAnomalies(
      allPayloads.map((p) => {
        const v = validateResponse(p);
        if (!v.ok) throw new Error(v.reason);
        return v;
      })
    );
    expect(anomalyCheck.status).toBe('hold');
    expect(anomalyCheck.held_for_review).toBe(true);
    expect(anomalyCheck.reasons.length).toBeGreaterThanOrEqual(2);

    await Promise.all(
      allPayloads.map((p) =>
        writeFile(join(responsesDir, `${p.id}.json`), JSON.stringify(p), 'utf8')
      )
    );

    // Even with --min-responses 5 (responseCount = 10 >= 5), severe manipulation MUST hold activation
    await execFileAsync(process.execPath, [
      AGGREGATOR_SCRIPT,
      '--responses-dir',
      responsesDir,
      '--output',
      outputPath,
      '--min-responses',
      '5',
    ]);

    const doc = JSON.parse(await readFile(outputPath, 'utf8'));
    expect(doc.response_count).toBe(10);
    expect(doc.status).toBe('collecting');
    expect(doc.weights).toBeNull();
    expect(doc.preliminary_weights).toBeTruthy();
    expect(doc.plutocratic_weights).toBeTruthy();
    expect(doc.anomaly_report.held_for_review).toBe(true);
    expect(doc.methodology.ci_method).toBe('student_t_95');
    expect(() => validateSurveyWeights(doc)).not.toThrow();
  });
});

describe('Issue #32 · Terminology, COICOP-2018 9/13 Coverage & Clean Open Data Export', () => {
  it('uses 13 COICOP-2018 divisions (9 covered) consistently and avoids 2025=100 ambiguity', () => {
    expect(ACADEMIC_CALIBRATION_META.coveredGroupCount).toBe(9);
    expect(ACADEMIC_CALIBRATION_META.totalCoicopGroupCount).toBe(13);
    expect(SOFTWARE_DATASET_CITATION.title).toContain('Oca 2025 = 100');

    const report = computeIndexReport('student_budget');
    for (const card of report.headlineHighlights) {
      expect(`${card.title} ${card.detail}`).not.toContain('2025=100');
    }
  });

  it('strips deprecated index2023 alias from Open Data JSON export and emits explicit base & COICOP metadata', () => {
    const report = computeIndexReport('student_budget');
    const payload = buildOpenDataJsonPayload(report, '2026-12-30T12:00:00.000Z');

    expect(payload.schema).toBe('hu-tufe-open-data-v1');
    expect(payload.basePeriod).toBe('2025-01');
    expect(payload.baseLabel).toBe('Oca 2025 = 100');
    expect(payload.coicopCoveredDivisions).toBe(9);
    expect(payload.coicopTotalDivisions).toBe(13);
    expect(payload.tuikWeightCoveragePct).toBeCloseTo(83.7, 2);

    expect(payload.headlineSeries.length).toBeGreaterThan(0);
    for (const pt of payload.headlineSeries) {
      expect(Object.prototype.hasOwnProperty.call(pt, 'index2023')).toBe(false);
      expect(pt.index).toBe(pt.index2025);
    }
  });

  it('documents Promotion/Discount, Quality/Shrinkflation, 2027 Chain-Linking, Uncertainty/Survey Policy, and Revision Log in docs/METHODOLOGY.md', async () => {
    const doc = await readFile(resolve(REPO_ROOT, 'docs/METHODOLOGY.md'), 'utf8');
    expect(doc).toContain('v1.2');
    expect(doc).toContain('9 / 13 COICOP-2018');
    expect(doc).not.toContain('9 / 12 COICOP-2018');
    expect(doc).toContain('Oca 2025 = 100');
    expect(doc).toContain('Kampanya ve İndirim Politikası');
    expect(doc).toContain('Shrinkflation');
    expect(doc).toContain('2027+ Yıllık Aralık Zincirleme');
    expect(doc).toContain('Student\'s $t$');
    expect(doc).toContain('Sürüm ve Revizyon Günlüğü');
  });
});
