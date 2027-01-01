import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_REFERENCES,
  CALIBRATION_WEIGHT_BY_GROUP,
  SOFTWARE_DATASET_CITATION,
} from '../src/data/academicCalibration';
import {
  formatAmountInputDisplay,
  parseAmountInput,
} from '../src/components/SurveyPage';
import {
  buildInternalItemSeries,
  computeChainedHeadlineIndex,
  computeChainLinkedGroupIndex,
  computeIndexReport,
  DISPLAY_START_PERIOD,
  FOOD_OVERLAP_WEIGHT_SHARE,
  isVisibleSeries,
  nextJanuaryAfter,
  PERIODS,
  reconstructGroupIndexFromSubgroups,
  resolveStudentWeights,
  type SurveyWeightsPayload,
} from '../src/data/indexEngine';
import {
  buildAllItemDefinitions,
  findRawItem,
  mapObservations,
  type WebTufeChainIndices,
} from '../src/data/itemRegistry';
import pricesJson from '../data/prices.json';
import webtufeJson from '../data/webtufe_and_weights.json';
import {
  buildWebTufeApparelSubgroups,
  normalizeSubgroupWeightsTo100,
  type WebTufeMonthlySubgroup,
} from '../src/data/subgroupCatalog';
import type { GroupId, PriceObservation, WeightProfileId } from '../src/types';
import { formatPct, formatPoints } from '../src/utils/format';

const VALID_GROUP_IDS = new Set<GroupId>([
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'bilgi_iletisim',
  'alkol_tutun',
  'egitim_kampus',
]);

describe.each<WeightProfileId>(['student_budget', 'tuik_2026'])(
  'computeIndexReport(%s)',
  (profile) => {
    const report = computeIndexReport(profile);

    it('normalizes all 9 expenditure group weights to exact 100.00 (±0.001)', () => {
      expect(report.groups).toHaveLength(9);
      const sum = report.groups.reduce(
        (acc, g) =>
          acc +
          (profile === 'tuik_2026'
            ? g.tuik2026NormalizedWeight
            : g.studentBudgetWeight),
        0
      );
      expect(Math.abs(sum - 100)).toBeLessThanOrEqual(0.001);

      for (const g of report.groups) {
        const indexed = g.items.filter((i) => i.inIndex && i.intraGroupWeight > 0);
        expect(indexed.length).toBeGreaterThan(0);
        const intraSum = indexed.reduce((acc, i) => acc + i.intraGroupWeight, 0);
        expect(Math.abs(intraSum - 100)).toBeLessThanOrEqual(0.01);
      }
    });

    it('anchors the public display window strictly at 2025-01 = 100', () => {
      expect(report.displayStartPeriod).toBe('2025-01');
      expect(DISPLAY_START_PERIOD).toBe('2025-01');
      expect(report.periods[0]).toBe('2025-01');
      expect(report.headlineSeries.length).toBe(report.displayMonthCount);
      expect(report.headlineSeries[0].period).toBe('2025-01');
      expect(report.headlineSeries[0].index).toBe(100);
      expect(report.headlineSeries[0].index2025).toBe(100);

      for (const pt of report.headlineSeries) {
        expect(pt.period >= '2025-01').toBe(true);
        expect(Number.isFinite(pt.index)).toBe(true);
        expect(pt.index).toBeGreaterThan(0);
        if (pt.mom !== null) expect(Number.isFinite(pt.mom)).toBe(true);
        if (pt.yoy !== null) expect(Number.isFinite(pt.yoy)).toBe(true);
      }
    });

    it('maintains A1 base consistency: cumulativeChange === latestIndex - 100', () => {
      expect(report.cumulativeChange).toBe(
        Number((report.latestIndex - 100).toFixed(2))
      );
      expect(report.latestIndex).toBe(report.latestHeadline.index);

      for (const g of report.groups) {
        expect(g.cumulativeChange).toBe(Number((g.latestIndex - 100).toFixed(2)));
      }
    });

    it('satisfies Laspeyres additive YoY contribution invariant (±0.05)', () => {
      const latestYoY = report.latestHeadline.yoy;
      expect(latestYoY).not.toBeNull();

      const contribValues = Object.values(report.latestHeadline.groupYoYContrib);
      expect(contribValues).toHaveLength(9);
      for (const val of contribValues) {
        expect(val).not.toBeNull();
        expect(Number.isFinite(val as number)).toBe(true);
      }

      const contribSum = contribValues.reduce<number>(
        (acc, v) => acc + (v ?? 0),
        0
      );
      expect(Math.abs(contribSum - (latestYoY as number))).toBeLessThanOrEqual(
        0.05
      );

      // Verify invariant across every display month that has a YoY value
      for (const pt of report.headlineSeries) {
        if (pt.yoy === null) continue;
        const monthSum = Object.values(pt.groupYoYContrib).reduce<number>(
          (acc, v) => acc + (v ?? 0),
          0
        );
        expect(Math.abs(monthSum - pt.yoy)).toBeLessThanOrEqual(0.05);
      }
    });

    it('produces finite 2025-01 = 100 series for every visible group and item', () => {
      for (const g of report.groups) {
        expect(VALID_GROUP_IDS.has(g.id)).toBe(true);
        expect(g.series.length).toBe(report.displayMonthCount);
        expect(g.series[0].period).toBe('2025-01');
        expect(g.series[0].index).toBe(100);
        expect(Number.isFinite(g.latestIndex)).toBe(true);

        for (const pt of g.series) {
          expect(Number.isFinite(pt.index)).toBe(true);
          expect(pt.index).toBeGreaterThan(0);
          if (pt.mom !== null) expect(Number.isFinite(pt.mom)).toBe(true);
          if (pt.yoy !== null) expect(Number.isFinite(pt.yoy)).toBe(true);
        }

        for (const item of g.items) {
          expect(Number.isFinite(item.latestPrice)).toBe(true);
          expect(item.latestPrice).toBeGreaterThan(0);
          for (const pt of item.series) {
            expect(Number.isFinite(pt.price)).toBe(true);
            if (pt.index !== null) {
              expect(Number.isFinite(pt.index)).toBe(true);
              expect(pt.index).toBeGreaterThan(0);
            }
          }
          if (item.inIndex) {
            const isWtChain = item.seriesMode.startsWith('webtufe_');
            const firstObsPeriod = item.observations[0]?.date.slice(0, 7);
            const expectedStart =
              !isWtChain && firstObsPeriod && firstObsPeriod > '2025-01'
                ? firstObsPeriod
                : '2025-01';
            expect(item.series[0].period).toBe(expectedStart);
            expect(item.series[0].index).toBe(100);
          }
        }
      }
    });

    it('aggregates all 9 groups into Web TÜFE-style COICOP subgroups with consistent Laspeyres math and YoY contributions', () => {
      expect(report.totalSubgroupCount).toBe(report.allSubgroups.length);
      expect(report.totalSubgroupCount).toBeGreaterThanOrEqual(30);

      const seenIds = new Set<string>();
      const headlineWeightSum = report.allSubgroups.reduce(
        (acc, sg) => acc + sg.headlineWeight,
        0
      );
      expect(Math.abs(headlineWeightSum - 100)).toBeLessThanOrEqual(0.2);

      for (const g of report.groups) {
        expect(g.subgroups.length).toBeGreaterThan(0);
        const intraSum = g.subgroups.reduce((acc, sg) => acc + sg.intraGroupWeight, 0);
        expect(Math.abs(intraSum - 100)).toBeLessThanOrEqual(0.01);

        const activeGroupWeight =
          profile === 'tuik_2026' ? g.tuik2026NormalizedWeight : g.studentBudgetWeight;
        const subgroupHeadlineWeightSum = g.subgroups.reduce(
          (acc, sg) => acc + sg.headlineWeight,
          0
        );
        expect(Math.abs(subgroupHeadlineWeightSum - activeGroupWeight)).toBeLessThanOrEqual(0.05);

        for (const sg of g.subgroups) {
          expect(seenIds.has(sg.id)).toBe(false);
          seenIds.add(sg.id);
          expect(sg.groupId).toBe(g.id);
          expect(sg.code.startsWith(`${g.code}.`)).toBe(true);
          expect(sg.series.length).toBeGreaterThan(0);
          expect(Number.isFinite(sg.latestIndex)).toBe(true);
          expect(sg.latestIndex).toBeGreaterThan(0);
          if (sg.basePeriod === DISPLAY_START_PERIOD) {
            expect(sg.cumulativeChange).toBe(Number((sg.latestIndex - 100).toFixed(2)));
          } else {
            expect(sg.cumulativeChange).toBeNull();
          }
          for (const pt of sg.series) {
            expect(Number.isFinite(pt.index)).toBe(true);
            expect(pt.index).toBeGreaterThan(0);
            if (pt.mom !== null) expect(Number.isFinite(pt.mom)).toBe(true);
            if (pt.yoy !== null) expect(Number.isFinite(pt.yoy)).toBe(true);
          }
        }

        // Verify subgroup headlineYoYContrib sums consistently to parent groupYoYContrib for every group (including giyim)
        const parentGroupYoYContrib = report.latestHeadline.groupYoYContrib[g.id];
        if (parentGroupYoYContrib !== null) {
          for (const sg of g.subgroups) {
            expect(sg.headlineYoYContrib).not.toBeNull();
            expect(Number.isFinite(sg.headlineYoYContrib as number)).toBe(true);
          }
          const subgroupContribSum = g.subgroups.reduce(
            (acc, sg) => acc + (sg.headlineYoYContrib ?? 0),
            0
          );
          expect(Math.abs(subgroupContribSum - parentGroupYoYContrib)).toBeLessThanOrEqual(0.05);
        }

        // For direct/hybrid groups, reconstructed subgroup indices must match parent group latestIndex:
        // - Fixed-base years: classic Laspeyres weighted sum
        // - Chain-linked years (e.g. 2027+): Eurostat HICP / chained Laspeyres via link month (Y-1)-12
        if (g.id !== 'giyim') {
          const latestYear = Number.parseInt(report.latestPeriod.slice(0, 4), 10);
          const isGroupChainedInLatestYear = g.chainLinkYears.includes(latestYear);
          const linkPeriod = `${latestYear - 1}-12`;
          const parentLinkIndex = isGroupChainedInLatestYear
            ? g.monthlyIndex[linkPeriod]
            : undefined;
          const reconstructed = reconstructGroupIndexFromSubgroups(
            g.subgroups.map((sg) => ({
              id: sg.id,
              weight: sg.intraGroupWeight,
              indexAtPeriod: sg.latestIndex,
              indexAtLink: isGroupChainedInLatestYear
                ? sg.series.find((pt) => pt.period === linkPeriod)?.index
                : undefined,
            })),
            parentLinkIndex
          );
          expect(Math.abs(reconstructed - g.latestIndex)).toBeLessThanOrEqual(0.05);
        } else {
          // Verify giyim Web TÜFE apparel subgroup decomposition weights & origin
          expect(g.subgroups.length).toBe(5);
          for (const sg of g.subgroups) {
            expect(sg.dataOrigin).toBe('webtufe');
            expect(sg.intraGroupWeight).toBeGreaterThan(0);
            expect(sg.headlineWeight).toBeGreaterThan(0);
          }
        }
      }
    });

    it('reports state-consistent weightSource metadata regardless of survey status', () => {
      const { status, isProxy, responseCount, minResponses, shortLabel, detailLabel } =
        report.weightSource;
      expect(['collecting', 'active']).toContain(status);
      expect(minResponses).toBeGreaterThan(0);
      expect(responseCount).toBeGreaterThanOrEqual(0);
      expect(
        status === 'active'
          ? !isProxy && responseCount >= minResponses
          : isProxy
      ).toBe(true);
      expect(shortLabel.length).toBeGreaterThan(0);
      expect(detailLabel.length).toBeGreaterThan(0);
    });

    it('computes 4-bucket dataQuality weight breakdown summing to ~100% with staleness reporting', () => {
      const {
        directObservedWeightPct,
        interpolatedWeightPct,
        proxyWeightPct,
        communityWeightPct,
        sparseItemsCount,
        staleItemsCount,
        staleWeightPct,
        staleItemIds,
        isPreliminary,
      } = report.dataQuality;

      expect(Number.isFinite(directObservedWeightPct)).toBe(true);
      expect(Number.isFinite(interpolatedWeightPct)).toBe(true);
      expect(Number.isFinite(proxyWeightPct)).toBe(true);
      expect(Number.isFinite(communityWeightPct)).toBe(true);
      expect(directObservedWeightPct).toBeGreaterThanOrEqual(0);
      expect(interpolatedWeightPct).toBeGreaterThan(0);
      expect(proxyWeightPct).toBeGreaterThanOrEqual(0);
      expect(communityWeightPct).toBeGreaterThan(5);

      const total =
        directObservedWeightPct +
        interpolatedWeightPct +
        proxyWeightPct +
        communityWeightPct;
      expect(Math.abs(total - 100)).toBeLessThanOrEqual(0.1);
      expect(sparseItemsCount).toBeGreaterThanOrEqual(0);
      expect(staleItemsCount).toBeGreaterThanOrEqual(2);
      expect(staleWeightPct).toBeGreaterThan(0);
      expect(staleItemIds).toContain('betam_ankara_kira_m2');
      expect(staleItemIds).toContain('hu_yemekhane_kahvalti_ogrenci');
      expect(typeof isPreliminary).toBe('boolean');
    });

    it('returns at least 4 dynamic headlineHighlights with valid groupId, subgroup percentages, and no raw TL prices', () => {
      expect(report.headlineHighlights.length).toBeGreaterThanOrEqual(4);
      for (const card of report.headlineHighlights) {
        expect(VALID_GROUP_IDS.has(card.groupId)).toBe(true);
        expect(card.id.trim().length).toBeGreaterThan(0);
        expect(card.kicker.trim().length).toBeGreaterThan(0);
        expect(card.title.trim().length).toBeGreaterThan(0);
        expect(card.metric.trim().length).toBeGreaterThan(0);
        expect(card.detail.trim().length).toBeGreaterThan(0);
        expect(`${card.title} ${card.metric} ${card.detail}`).not.toContain('₺');
      }
    });
  }
);

describe('resolveStudentWeights (synthetic survey payload fixtures)', () => {
  const validSurveyWeights: Record<string, number> = {
    gida: 22.5,
    ulastirma: 8.5,
    barinma: 31.0,
    yemekhane_kafe: 14.5,
    giyim: 7.5,
    spor_kultur: 5.0,
    iletisim: 3.5,
    alkol_tutun: 4.5,
    egitim: 3.0,
  };

  it('returns Kırklareli proxy weights when status is collecting', () => {
    const resolved = resolveStudentWeights({
      status: 'collecting',
      response_count: 18,
      min_responses: 50,
      weights: validSurveyWeights,
    });

    expect(resolved.weightSource.status).toBe('collecting');
    expect(resolved.weightSource.isProxy).toBe(true);
    expect(resolved.weightSource.responseCount).toBe(18);
    expect(resolved.weightSource.minResponses).toBe(50);
    expect(resolved.weightSource.detailLabel).toContain('18/50');

    const total = Object.values(resolved.weights).reduce((acc, w) => acc + w, 0);
    expect(total).toBeCloseTo(100, 6);
    // Proxy weights must reflect CALIBRATION_WEIGHT_BY_GROUP proportions, not survey weights
    const rawCalibTotal = Object.values(CALIBRATION_WEIGHT_BY_GROUP).reduce((a, b) => a + b, 0);
    const expectedGida = (CALIBRATION_WEIGHT_BY_GROUP.gida / rawCalibTotal) * 100;
    expect(Math.abs(resolved.weights.gida - expectedGida)).toBeLessThanOrEqual(0.02);
  });

  it('activates survey weights when status is active with all 9 valid survey keys (mapping iletisim & egitim)', () => {
    // Non-100 raw totals to also verify Hamilton normalization to exact 100.00
    const rawUnnormalized: Record<string, number> = {
      gida: 60,
      ulastirma: 20,
      barinma: 90,
      yemekhane_kafe: 45,
      giyim: 25,
      spor_kultur: 15,
      iletisim: 11,
      alkol_tutun: 17,
      egitim: 17,
    }; // sum = 300

    const resolved = resolveStudentWeights({
      status: 'active',
      response_count: 74,
      min_responses: 50,
      weights: rawUnnormalized,
    });

    expect(resolved.weightSource.status).toBe('active');
    expect(resolved.weightSource.isProxy).toBe(false);
    expect(resolved.weightSource.responseCount).toBe(74);
    expect(resolved.weightSource.minResponses).toBe(50);
    expect(resolved.weightSource.shortLabel).toContain('Anket');
    expect(resolved.weightSource.detailLabel).toContain('n = 74');

    const sum = Object.values(resolved.weights).reduce((acc, w) => acc + w, 0);
    expect(Number(sum.toFixed(2))).toBe(100);

    // Exact mapping verification: iletisim -> bilgi_iletisim (11/300 = 3.67%), egitim -> egitim_kampus (17/300 = 5.67%)
    expect(resolved.weights.gida).toBe(20);
    expect(resolved.weights.barinma).toBe(30);
    expect(resolved.weights.bilgi_iletisim).toBeCloseTo((11 / 300) * 100, 1);
    expect(resolved.weights.egitim_kampus).toBeCloseTo((17 / 300) * 100, 1);
  });

  it('falls back safely to proxy weights when active payload has missing group, NaN, Infinity, negative, or <= 0 total', () => {
    const proxyBaseline = resolveStudentWeights({
      status: 'collecting',
      response_count: 0,
      min_responses: 50,
      weights: null,
    }).weights;

    const invalidCases: Array<[string, SurveyWeightsPayload]> = [
      [
        'missing group (egitim omitted)',
        {
          status: 'active',
          response_count: 60,
          min_responses: 50,
          weights: Object.fromEntries(
            Object.entries(validSurveyWeights).filter(([k]) => k !== 'egitim')
          ),
        },
      ],
      [
        'NaN weight value',
        {
          status: 'active',
          response_count: 60,
          min_responses: 50,
          weights: { ...validSurveyWeights, iletisim: Number.NaN },
        },
      ],
      [
        'Infinity weight value',
        {
          status: 'active',
          response_count: 60,
          min_responses: 50,
          weights: { ...validSurveyWeights, gida: Number.POSITIVE_INFINITY },
        },
      ],
      [
        'negative weight value',
        {
          status: 'active',
          response_count: 60,
          min_responses: 50,
          weights: { ...validSurveyWeights, barinma: -5 },
        },
      ],
      [
        'all-zero weights (total <= 0)',
        {
          status: 'active',
          response_count: 60,
          min_responses: 50,
          weights: Object.fromEntries(Object.keys(validSurveyWeights).map((k) => [k, 0])),
        },
      ],
      [
        'null weights object',
        {
          status: 'active',
          response_count: 60,
          min_responses: 50,
          weights: null,
        },
      ],
    ];

    for (const [, payload] of invalidCases) {
      const resolved = resolveStudentWeights(payload);
      expect(resolved.weightSource.isProxy).toBe(true);
      expect(resolved.weightSource.status).toBe('collecting');
      expect(resolved.weights).toEqual(proxyBaseline);
    }

    // Non-finite response_count & non-positive min_responses default safely to 0 and 50
    const sanitizedMeta = resolveStudentWeights({
      status: 'collecting',
      response_count: Number.NaN,
      min_responses: 0,
      weights: null,
    });
    expect(sanitizedMeta.weightSource.responseCount).toBe(0);
    expect(sanitizedMeta.weightSource.minResponses).toBe(50);
  });
});

describe('isVisibleSeries', () => {
  const obs = (date: string, price = 100): PriceObservation => ({
    date,
    price,
    confidence: 'verified',
  });

  it('always returns true for indexed series regardless of observation count', () => {
    expect(isVisibleSeries({ inIndex: true, observations: [] })).toBe(true);
    expect(isVisibleSeries({ inIndex: true, observations: [obs('2025-01-10')] })).toBe(true);
  });

  it('requires at least 2 distinct observation dates for non-indexed series', () => {
    expect(isVisibleSeries({ inIndex: false, observations: [] })).toBe(false);
    expect(isVisibleSeries({ inIndex: false, observations: [obs('2025-05-01')] })).toBe(false);
    expect(
      isVisibleSeries({
        inIndex: false,
        observations: [obs('2025-05-01', 100), obs('2025-05-01', 105)],
      })
    ).toBe(false);
    expect(
      isVisibleSeries({
        inIndex: false,
        observations: [obs('2025-05-01', 100), obs('2025-05-02', 105)],
      })
    ).toBe(true);
    expect(
      isVisibleSeries({
        inIndex: false,
        observations: [obs('2025-05-01', 100), obs('2025-05-01', 102), obs('2025-06-01', 110)],
      })
    ).toBe(true);
  });
});

describe('buildInternalItemSeries (pure synthetic series modes)', () => {
  const obs = (date: string, price: number): PriceObservation => ({
    date,
    price,
    confidence: 'verified',
  });

  const latestPeriod = PERIODS[PERIODS.length - 1];

  function buildAllInternalPeriods(): string[] {
    const [endY, endM] = latestPeriod.split('-').map((n) => parseInt(n, 10));
    const list: string[] = [];
    for (let y = 2023; y <= endY; y++) {
      const maxM = y === endY ? endM : 12;
      for (let m = 1; m <= maxM; m++) {
        list.push(`${y}-${String(m).padStart(2, '0')}`);
      }
    }
    return list;
  }

  const allInternalPeriods = buildAllInternalPeriods();

  function makeSyntheticChains(
    foodOverride?: Record<string, number>,
    foodCompOverride?: Record<string, number>
  ): WebTufeChainIndices {
    const food: Record<string, number> = {};
    const apparel: Record<string, number> = {};
    const comms: Record<string, number> = {};
    const alctob: Record<string, number> = {};
    allInternalPeriods.forEach((p, idx) => {
      food[p] = foodOverride?.[p] ?? 100 + idx * 2;
      apparel[p] = 100 + idx;
      comms[p] = 100 + idx * 0.5;
      alctob[p] = 100 + idx * 3;
    });
    return {
      food,
      apparel,
      comms,
      alctob,
      ...(foodCompOverride ? { foodComplementary: foodCompOverride } : {}),
    };
  }

  it('handles step mode without backward constant-fill before first observation, with forward carry and 2025-01 = 100 rebasing', () => {
    const empty = buildInternalItemSeries([], 'step');
    expect(empty.internalPrice).toEqual({});
    expect(empty.internalIndex).toEqual({});

    const { internalPrice, internalIndex } = buildInternalItemSeries(
      [obs('2024-06-01', 50), obs('2025-03-15', 75), obs('2025-09-01', 100)],
      'step'
    );

    expect(internalPrice['2023-01']).toBeUndefined();
    expect(internalPrice['2024-05']).toBeUndefined();
    expect(internalIndex['2024-05']).toBeUndefined();
    expect(internalPrice['2024-06']).toBe(50);
    expect(internalPrice['2025-01']).toBe(50);
    expect(internalPrice['2025-02']).toBe(50);
    expect(internalPrice['2025-03']).toBe(75);
    expect(internalPrice['2025-08']).toBe(75);
    expect(internalPrice['2025-09']).toBe(100);
    expect(internalPrice[latestPeriod]).toBe(100);

    expect(internalIndex['2025-01']).toBeCloseTo(100, 8);
    expect(internalIndex['2025-03']).toBeCloseTo(150, 8);
    expect(internalIndex['2025-09']).toBeCloseTo(200, 8);
  });

  it('bridges interpolated_chain gaps proportionally to chains.food without backward extrapolation before first anchor', () => {
    const customFood: Record<string, number> = {};
    allInternalPeriods.forEach((p, idx) => {
      customFood[p] = 100 + idx;
    });
    // Explicitly control 2025-01..2025-06 values for exact arithmetic verification
    customFood['2025-01'] = 80;
    customFood['2025-02'] = 100; // anchor 1 (price 200)
    customFood['2025-03'] = 120; // t = (120-100)/(180-100) = 0.25 => price 220
    customFood['2025-04'] = 160; // t = (160-100)/(180-100) = 0.75 => price 260
    customFood['2025-05'] = 180; // anchor 2 (price 280)
    customFood['2025-06'] = 225; // post-anchor ratio = 225/180 = 1.25 => price 350

    const chains = makeSyntheticChains(customFood);
    const { internalPrice, internalIndex } = buildInternalItemSeries(
      [obs('2025-02-10', 200), obs('2025-05-15', 280)],
      'interpolated_chain',
      chains
    );

    // Exact anchors
    expect(internalPrice['2025-02']).toBeCloseTo(200, 8);
    expect(internalPrice['2025-05']).toBeCloseTo(280, 8);
    // Proportional bridging between anchors
    expect(internalPrice['2025-03']).toBeCloseTo(220, 8);
    expect(internalPrice['2025-04']).toBeCloseTo(260, 8);
    // No backward extrapolation before first anchor (Issue #14)
    expect(internalPrice['2025-01']).toBeUndefined();
    expect(internalIndex['2025-01']).toBeUndefined();
    // Forward extrapolation after last anchor: 280 * (225 / 180) = 350
    expect(internalPrice['2025-06']).toBeCloseTo(350, 8);
    // Rebased cleanly to first anchor (2025-02 = 100) when 2025-01 is unobserved
    expect(internalIndex['2025-02']).toBeCloseTo(100, 8);
    expect(internalIndex['2025-06']).toBeCloseTo((350 / 200) * 100, 8);
  });

  it('falls back to linear time interpolation in interpolated_chain when fNext === fPrev and clamps out-of-range ratios', () => {
    const flatFood: Record<string, number> = {};
    for (const p of allInternalPeriods) {
      flatFood[p] = 100;
    }
    const chains = makeSyntheticChains(flatFood);
    const { internalPrice, internalIndex } = buildInternalItemSeries(
      [obs('2025-01-05', 100), obs('2025-05-05', 140)],
      'interpolated_chain',
      chains
    );

    // fNext === fPrev === 100 -> linear step of +10/month across 4-month span (no NaN)
    expect(internalPrice['2025-01']).toBeCloseTo(100, 8);
    expect(internalPrice['2025-02']).toBeCloseTo(110, 8);
    expect(internalPrice['2025-03']).toBeCloseTo(120, 8);
    expect(internalPrice['2025-04']).toBeCloseTo(130, 8);
    expect(internalPrice['2025-05']).toBeCloseTo(140, 8);
    for (const p of allInternalPeriods) {
      if (p < '2025-01') {
        expect(internalPrice[p]).toBeUndefined();
        expect(internalIndex[p]).toBeUndefined();
      } else {
        expect(Number.isFinite(internalPrice[p])).toBe(true);
        expect(Number.isFinite(internalIndex[p])).toBe(true);
      }
    }

    // Clamp t to [0, 1] when intermediate food chain dips below fPrev or exceeds fNext
    const nonMonotonicFood = { ...flatFood, '2025-01': 100, '2025-02': 80, '2025-03': 200, '2025-04': 120 };
    const clamped = buildInternalItemSeries(
      [obs('2025-01-01', 100), obs('2025-04-01', 130)],
      'interpolated_chain',
      makeSyntheticChains(nonMonotonicFood)
    );
    expect(clamped.internalPrice['2025-02']).toBeCloseTo(100, 8); // t clamped to 0
    expect(clamped.internalPrice['2025-03']).toBeCloseTo(130, 8); // t clamped to 1
  });

  it('handles snapshot_only mode for empty, post-2025-01, pre-2025-01, and beyond-latest observations', () => {
    const empty = buildInternalItemSeries([], 'snapshot_only');
    expect(empty.internalPrice).toEqual({});
    expect(empty.internalIndex).toEqual({});

    // Post-2025-01 observations start at first observation month
    const post2025 = buildInternalItemSeries(
      [obs('2025-06-10', 80), obs('2025-10-05', 100)],
      'snapshot_only'
    );
    expect(post2025.internalPrice['2025-01']).toBeUndefined();
    expect(post2025.internalPrice['2025-05']).toBeUndefined();
    expect(post2025.internalPrice['2025-06']).toBe(80);
    expect(post2025.internalIndex['2025-06']).toBeCloseTo(100, 8);
    expect(post2025.internalPrice['2025-09']).toBe(80);
    expect(post2025.internalPrice['2025-10']).toBe(100);
    expect(post2025.internalIndex['2025-10']).toBeCloseTo(125, 8);

    // Pre-2025-01 observations clamp startPeriod to DISPLAY_START_PERIOD (2025-01)
    const pre2025 = buildInternalItemSeries(
      [obs('2024-05-01', 40), obs('2025-04-01', 60)],
      'snapshot_only'
    );
    expect(pre2025.internalPrice['2024-05']).toBeUndefined();
    expect(pre2025.internalPrice['2024-12']).toBeUndefined();
    expect(pre2025.internalPrice['2025-01']).toBe(40);
    expect(pre2025.internalIndex['2025-01']).toBeCloseTo(100, 8);
    expect(pre2025.internalPrice['2025-04']).toBe(60);
    expect(pre2025.internalIndex['2025-04']).toBeCloseTo(150, 8);

    // Observation after latestPeriod falls back to populating latestPeriod with index 100
    const futureOnly = buildInternalItemSeries([obs('2099-01-01', 250)], 'snapshot_only');
    expect(Object.keys(futureOnly.internalPrice)).toEqual([latestPeriod]);
    expect(futureOnly.internalPrice[latestPeriod]).toBe(250);
    expect(futureOnly.internalIndex[latestPeriod]).toBe(100);
  });

  it('routes webtufe_*_chain modes to the corresponding chain and prefers foodComplementary', () => {
    const foodComp: Record<string, number> = {};
    for (const p of allInternalPeriods) foodComp[p] = 177;

    const withComp = makeSyntheticChains(undefined, foodComp);
    const resComp = buildInternalItemSeries([], 'webtufe_food_chain', withComp);
    expect(resComp.internalIndex['2025-01']).toBe(177);
    expect(resComp.internalPrice['2025-01']).toBe(177);

    const withoutComp = makeSyntheticChains();
    const resFallback = buildInternalItemSeries([], 'webtufe_food_chain', withoutComp);
    expect(resFallback.internalIndex['2025-01']).toBe(withoutComp.food['2025-01']);

    const resApparel = buildInternalItemSeries([], 'webtufe_apparel_chain', withoutComp);
    expect(resApparel.internalIndex['2025-01']).toBe(withoutComp.apparel['2025-01']);
  });
});

describe('subgroupCatalog (normalizeSubgroupWeightsTo100 & buildWebTufeApparelSubgroups)', () => {
  it('normalizes subgroup weights to exact 100.00 via Hamilton method and handles total <= 0', () => {
    const thirds = normalizeSubgroupWeightsTo100([1, 1, 1]);
    expect(thirds).toEqual([33.34, 33.33, 33.33]);
    expect(Number(thirds.reduce((a, b) => a + b, 0).toFixed(2))).toBe(100);

    const uneven = normalizeSubgroupWeightsTo100([12.345, 23.456, 64.199]);
    expect(Number(uneven.reduce((a, b) => a + b, 0).toFixed(2))).toBe(100);

    expect(normalizeSubgroupWeightsTo100([7])).toEqual([100]);
    expect(normalizeSubgroupWeightsTo100([0, 0, 0])).toEqual([0, 0, 0]);
    expect(normalizeSubgroupWeightsTo100([-5, -10])).toEqual([0, 0]);
    expect(normalizeSubgroupWeightsTo100([])).toEqual([]);
  });

  it('builds Web TÜFE apparel subgroups with proportional YoY contribution allocation and handles edge cases', () => {
    // Production fixture with non-null groupYoYContrib
    const liveWithContrib = buildWebTufeApparelSubgroups(8.0, 2.4);
    expect(liveWithContrib.length).toBe(5);
    const intraSum = liveWithContrib.reduce((s, sg) => s + sg.intraGroupWeight, 0);
    expect(Number(intraSum.toFixed(2))).toBe(100);
    const headlineWeightSum = liveWithContrib.reduce((s, sg) => s + sg.headlineWeight, 0);
    expect(Math.abs(headlineWeightSum - 8.0)).toBeLessThanOrEqual(0.05);
    const contribSum = liveWithContrib.reduce((s, sg) => s + (sg.headlineYoYContrib ?? 0), 0);
    expect(Math.abs(contribSum - 2.4)).toBeLessThanOrEqual(0.05);

    // Null groupYoYContrib yields null headlineYoYContrib for every subgroup
    const liveNullContrib = buildWebTufeApparelSubgroups(8.0, null);
    expect(liveNullContrib.length).toBe(5);
    for (const sg of liveNullContrib) {
      expect(sg.headlineYoYContrib).toBeNull();
    }

    // Filters out entries with monthly.length < 2 -> returns [] when none valid
    const invalidMonthly: WebTufeMonthlySubgroup[] = [
      {
        name: 'Tek Aylık Seri',
        weight: 10,
        mom: 1.5,
        yoy: 12,
        yoy_contrib: 0.5,
        monthly: [{ period: '2026-01', mom: 1.5 }],
      },
    ];
    expect(buildWebTufeApparelSubgroups(8.0, 1.5, invalidMonthly)).toEqual([]);

    // rawContribSum === 0 (cancelling or zero contributions) safely sets headlineYoYContrib to null
    const zeroContribFixtures: WebTufeMonthlySubgroup[] = [
      {
        name: 'Çocuk Özel Giyim',
        weight: 60,
        mom: 2.0,
        yoy: 10.0,
        yoy_contrib: 0.5,
        monthly: [
          { period: '2026-02', mom: 10.0 },
          { period: '2026-01', mom: 0.0 },
        ], // intentionally unsorted to test chronological sorting
      },
      {
        name: 'Spor Ayakkabı',
        weight: 40,
        mom: -1.0,
        yoy: 5.0,
        yoy_contrib: -0.5,
        monthly: [
          { period: '2026-01', mom: 0.0 },
          { period: '2026-02', mom: 5.0 },
        ],
      },
    ];
    const zeroContribResult = buildWebTufeApparelSubgroups(10.0, 1.8, zeroContribFixtures);
    expect(zeroContribResult).toHaveLength(2);
    expect(zeroContribResult[0].id).toBe('giyim_cocuk_ozel_giyim');
    expect(zeroContribResult[0].basePeriod).toBe('2026-01');
    expect(zeroContribResult[0].series.map((pt) => pt.period)).toEqual(['2026-01', '2026-02']);
    expect(zeroContribResult[0].series[0].index).toBe(100);
    expect(zeroContribResult[0].series[0].mom).toBeNull();
    expect(zeroContribResult[0].series[1].index).toBe(110);
    expect(zeroContribResult[0].cumulativeChange).toBeNull();
    expect(zeroContribResult[0].description).toContain('Çocuk Özel Giyim');
    expect(zeroContribResult[0].headlineYoYContrib).toBeNull();
    expect(zeroContribResult[1].headlineYoYContrib).toBeNull();
  });
});

describe('Basket diversification & representativeness invariants', () => {
  const report = computeIndexReport('student_budget');
  const groupById = new Map(report.groups.map((g) => [g.id, g]));

  it('balances barinma across university/KYK/private dorms, asking-rent indicator, and realistic utilities', () => {
    const barinma = groupById.get('barinma')!;
    const indexed = barinma.items.filter((i) => i.inIndex && i.intraGroupWeight > 0);
    const weightOf = (ids: string[]) =>
      indexed.filter((i) => ids.includes(i.id)).reduce((s, i) => s + i.intraGroupWeight, 0);

    const betam = indexed.find((i) => i.id === 'betam_ankara_kira_m2');
    expect(betam?.intraGroupWeight).toBeGreaterThanOrEqual(30);
    expect(betam?.shortName).toMatch(/İlan|Yeni Sözleşme/i);

    const atatepe = indexed.find((i) => i.id === 'atatepe_2k_yillik');
    expect(atatepe?.inIndex).toBe(true);
    expect(atatepe?.intraGroupWeight).toBeGreaterThanOrEqual(5);
    expect(barinma.subgroups.some((sg) => sg.id === 'barinma_ozel_yurt')).toBe(true);

    const utilitiesWeight = weightOf([
      'epdk_elektrik_mesken_dusuk',
      'baskentgaz_ankara_dogalgaz_m3',
      'aski_ankara_su_mesken_k1',
    ]);
    expect(utilitiesWeight).toBeGreaterThanOrEqual(10);
    expect(utilitiesWeight).toBeLessThanOrEqual(15);
  });

  it('excludes YKS from enrolled-student education basket, aligns alcohol-tobacco to COICOP 02.1-02.2, and de-duplicates food chain', () => {
    const edu = groupById.get('egitim_kampus')!;
    const yks = edu.items.find((i) => i.id === 'osym_yks_oturum');
    expect(yks?.inIndex).toBe(false);
    expect(yks?.intraGroupWeight).toBe(0);

    const allDefs = buildAllItemDefinitions({ food: {}, apparel: {}, comms: {}, alctob: {} });
    const stationeryChainTotal = allDefs
      .filter((i) => i.groupId === 'egitim_kampus' && i.id.startsWith('ofisgross_'))
      .reduce((sum, i) => sum + (i.chainWeight ?? 0), 0);
    expect(stationeryChainTotal).toBeGreaterThanOrEqual(30);

    const alctob = groupById.get('alkol_tutun')!;
    const alctobWeight = (id: string) => alctob.items.find((i) => i.id === id)?.intraGroupWeight ?? 0;
    expect(alctobWeight('sigara_orta_segment')).toBe(78);
    expect(alctobWeight('bira_50cl_efes_tuborg')).toBe(10);
    expect(alctobWeight('raki_70cl_yeni_raki')).toBe(10);
    expect(alctobWeight('webtufe_alkol_tutun')).toBe(2);

    expect(FOOD_OVERLAP_WEIGHT_SHARE).toBeGreaterThan(0.1);
    expect(FOOD_OVERLAP_WEIGHT_SHARE).toBeLessThan(0.2);
    const gida = groupById.get('gida')!;
    const wtFood = gida.items.find((i) => i.id === 'webtufe_gida_genel');
    expect(wtFood?.shortName).toMatch(/ŞOK Hariç/i);
  });

  it('uses observation-first confidence so community_reported dining prices are never masked as verified', () => {
    const dining = groupById.get('yemekhane_kafe')!;
    const rez = dining.items.find((i) => i.id === 'hu_yemekhane_ogun_ogrenci');
    const rezsiz = dining.items.find((i) => i.id === 'hu_yemekhane_ogun_rezervasyonsuz');
    expect(rez?.confidence).toBe('community_reported');
    expect(rezsiz?.confidence).toBe('community_reported');
  });

  it('diversifies spor_kultur with Ankara theater, cinema, and museum student tariffs', () => {
    const sk = groupById.get('spor_kultur')!;
    const indexed = sk.items.filter((i) => i.inIndex && i.intraGroupWeight > 0);
    const cultureWeight = indexed
      .filter((i) =>
        ['dt_ankara_ogrenci_bilet', 'sinema_ankara_aff_ogrenci', 'muzekart_indirimli_ogrenci'].includes(
          i.id
        )
      )
      .reduce((s, i) => s + i.intraGroupWeight, 0);

    expect(cultureWeight).toBeGreaterThanOrEqual(40);
  });

  it('includes ÖSYM exam fees as indexed items inside egitim_kampus', () => {
    const edu = groupById.get('egitim_kampus')!;
    const indexed = edu.items.filter((i) => i.inIndex && i.intraGroupWeight > 0);
    const osymWeight = indexed
      .filter((i) => i.id.startsWith('osym_'))
      .reduce((s, i) => s + i.intraGroupWeight, 0);

    expect(osymWeight).toBeGreaterThanOrEqual(55);
  });

  it('includes intercity rail & AŞTİ bus in ulastirma and student digital subscriptions in bilgi_iletisim', () => {
    const transport = groupById.get('ulastirma')!;
    const yht = transport.items.find((i) => i.id === 'tcdd_yht_ankara_istanbul');
    const asti = transport.items.find((i) => i.id === 'asti_ankara_istanbul_otobus');
    expect(yht?.inIndex).toBe(true);
    expect(yht?.intraGroupWeight).toBeGreaterThanOrEqual(10);
    expect(asti?.inIndex).toBe(true);
    expect(asti?.intraGroupWeight).toBeGreaterThanOrEqual(5);

    const comms = groupById.get('bilgi_iletisim')!;
    const subWeight = comms.items
      .filter((i) => i.inIndex && ['spotify_premium_ogrenci', 'youtube_premium_ogrenci'].includes(i.id))
      .reduce((s, i) => s + i.intraGroupWeight, 0);
    expect(subWeight).toBeGreaterThanOrEqual(10);
  });

  it('tracks both reserved and unreserved campus dining while capping community estimates', () => {
    const dining = groupById.get('yemekhane_kafe')!;
    const rezsiz = dining.items.find((i) => i.id === 'hu_yemekhane_ogun_rezervasyonsuz');
    expect(rezsiz?.inIndex).toBe(true);
    expect(rezsiz?.intraGroupWeight).toBeGreaterThanOrEqual(10);

    const estimateWeight = dining.items
      .filter((i) => i.inIndex && i.confidence === 'community_estimate')
      .reduce((s, i) => s + i.intraGroupWeight, 0);
    expect(estimateWeight).toBeLessThanOrEqual(15);
  });
});

describe('Turkish numeric formatters (formatPct & formatPoints)', () => {
  it('formats negative, signed positive, unsigned, zero, and null percentages correctly', () => {
    expect(formatPct(-2.3, 2)).toBe('-%2,30');
    expect(formatPct(-2.3, 2, true)).toBe('-%2,30');
    expect(formatPct(2.3, 2, true)).toBe('+%2,30');
    expect(formatPct(2.3, 2, false)).toBe('%2,30');
    expect(formatPct(0, 2, true)).toBe('%0,00');
    expect(formatPct(-0.001, 2, true)).toBe('%0,00');
    expect(formatPct(null)).toBe('—');
    expect(formatPct(undefined)).toBe('—');
    expect(formatPct(Number.NaN)).toBe('—');
  });

  it('formats contribution points without double-sign artifacts (+-)', () => {
    const neg = formatPoints(-0.45, 2);
    expect(neg).not.toContain('+-');
    expect(neg).toBe('-0,45 puan');

    expect(formatPoints(0.45, 2)).toBe('+0,45 puan');
    expect(formatPoints(0, 2)).toBe('0,00 puan');
    expect(formatPoints(-0.001, 2)).toBe('0,00 puan');
    expect(formatPoints(null)).toBe('—');
    expect(formatPoints(undefined)).toBe('—');
  });
});

describe('Academic bibliography separation', () => {
  it('excludes own project author (Hasdemir) from external ACADEMIC_REFERENCES', () => {
    expect(ACADEMIC_REFERENCES.length).toBeGreaterThan(0);
    for (const ref of ACADEMIC_REFERENCES) {
      const combined = `${ref.id} ${ref.authorsAndYear} ${ref.title} ${ref.apaPlainText}`;
      expect(combined).not.toMatch(/Hasdemir/i);
    }
  });

  it('places own project citation inside dedicated SOFTWARE_DATASET_CITATION', () => {
    expect(SOFTWARE_DATASET_CITATION.authorsAndYear).toMatch(/Hasdemir/i);
    expect(SOFTWARE_DATASET_CITATION.apaPlainText).toMatch(/Hasdemir/i);
    expect(SOFTWARE_DATASET_CITATION.url).toContain('hacettepe-price-index');
  });
});

describe('Annual chain-linked Laspeyres (computeChainLinkedGroupIndex)', () => {
  const periods = ['2025-01', '2026-12', '2027-01', '2027-02', '2027-03'];

  it('admits newly tracked 2026-12 items at 2027-01 with zero base discontinuity and exact proportional sensitivity', () => {
    const result = computeChainLinkedGroupIndex(periods, [
      {
        id: 'core_a',
        inIndex: true,
        intraGroupWeight: 60,
        internalMonthlyIndex: {
          '2025-01': 100,
          '2026-12': 150,
          '2027-01': 150,
          '2027-02': 150,
          '2027-03': 165, // +10% vs 2026-12
        },
        internalMonthlyPrice: {
          '2025-01': 100,
          '2026-12': 150,
          '2027-01': 150,
          '2027-02': 150,
          '2027-03': 165,
        },
      },
      {
        id: 'core_b',
        inIndex: true,
        intraGroupWeight: 40,
        internalMonthlyIndex: {
          '2025-01': 100,
          '2026-12': 125,
          '2027-01': 125,
          '2027-02': 125,
          '2027-03': 125,
        },
        internalMonthlyPrice: {
          '2025-01': 40,
          '2026-12': 50,
          '2027-01': 50,
          '2027-02': 50,
          '2027-03': 50,
        },
      },
      {
        id: 'new_live_item',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 25, // 25 / (60+40+25) = 20% of 2027 chained basket
        internalMonthlyIndex: {
          '2026-12': 100,
          '2027-01': 100,
          '2027-02': 120,
          '2027-03': 120,
        },
        internalMonthlyPrice: {
          '2026-12': 200,
          '2027-01': 200, // flat at entry
          '2027-02': 240, // +20% vs 2026-12
          '2027-03': 240,
        },
      },
      {
        id: 'missing_link_anchor',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 15,
        internalMonthlyIndex: { '2027-01': 100, '2027-02': 200 },
        internalMonthlyPrice: { '2027-01': 50, '2027-02': 100 }, // no 2026-12 price -> must be skipped
      },
    ]);

    // Pre-2027: exact fixed-base Laspeyres (0.6*150 + 0.4*125 = 140)
    expect(result.indexByPeriod['2025-01']).toBeCloseTo(100, 8);
    expect(result.indexByPeriod['2026-12']).toBeCloseTo(140, 8);
    expect(result.activeBasketCountsByYear[2026]).toBe(2);

    // 2027-01: new_live_item admitted (missing_link_anchor skipped), flat prices => ZERO step jump
    expect(result.chainLinkYears).toEqual([2027]);
    expect(result.activeBasketCountsByYear[2027]).toBe(3);
    expect(result.indexByPeriod['2027-01']).toBeCloseTo(140, 8);

    // 2027-02: only new_live_item rose +20% with 25/125 = 20% weight => +4.0% on 140 = 145.6
    expect(result.indexByPeriod['2027-02']).toBeCloseTo(145.6, 8);

    // 2027-03: core_a +10% (60/125 = 48% weight -> +4.8%) & new_live_item +20% (20% weight -> +4.0%) => +8.8% on 140 = 152.32
    expect(result.indexByPeriod['2027-03']).toBeCloseTo(152.32, 8);
    expect(result.latestActiveWeights).toEqual({
      core_a: 60,
      core_b: 40,
      new_live_item: 25,
    });
  });

  it('chains smoothly across multiple years (2025 -> 2027 -> 2028) without discontinuity', () => {
    const multiPeriods = ['2025-01', '2026-12', '2027-01', '2027-12', '2028-01', '2028-02'];
    const result = computeChainLinkedGroupIndex(multiPeriods, [
      {
        id: 'core_a',
        inIndex: true,
        intraGroupWeight: 50,
        internalMonthlyIndex: {
          '2025-01': 100,
          '2026-12': 120,
          '2027-01': 120,
          '2027-12': 150, // +25% in 2027
          '2028-01': 150,
          '2028-02': 165, // +10% in 2028
        },
        internalMonthlyPrice: {
          '2025-01': 100,
          '2026-12': 120,
          '2027-01': 120,
          '2027-12': 150,
          '2028-01': 150,
          '2028-02': 165,
        },
      },
      {
        id: 'live_2027',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 50, // equal weight with core_a in 2027 & 2028
        internalMonthlyIndex: {
          '2026-12': 100,
          '2027-01': 100,
          '2027-12': 110, // +10% in 2027
          '2028-01': 110,
          '2028-02': 132, // +20% in 2028
        },
        internalMonthlyPrice: {
          '2026-12': 50,
          '2027-01': 50,
          '2027-12': 55,
          '2028-01': 55,
          '2028-02': 66,
        },
      },
    ]);

    expect(result.chainLinkYears).toEqual([2027, 2028]);
    expect(result.indexByPeriod['2026-12']).toBeCloseTo(120, 8);
    expect(result.indexByPeriod['2027-01']).toBeCloseTo(120, 8);
    // 2027-12: average of +25% and +10% = +17.5% on 120 => 141.0
    expect(result.indexByPeriod['2027-12']).toBeCloseTo(141, 8);
    // 2028-01: flat at second link => ZERO jump (141.0)
    expect(result.indexByPeriod['2028-01']).toBeCloseTo(141, 8);
    // 2028-02: average of +10% and +20% = +15% on 141.0 => 162.15
    expect(result.indexByPeriod['2028-02']).toBeCloseTo(162.15, 8);
  });

  it('preserves pure fixed-base Laspeyres in 2027+ when a group has no chained items', () => {
    const result = computeChainLinkedGroupIndex(
      ['2025-01', '2026-12', '2027-01'],
      [
        {
          id: 'core_a',
          inIndex: true,
          intraGroupWeight: 50,
          internalMonthlyIndex: { '2025-01': 100, '2026-12': 200, '2027-01': 220 },
          internalMonthlyPrice: { '2025-01': 10, '2026-12': 20, '2027-01': 22 },
        },
        {
          id: 'core_b',
          inIndex: true,
          intraGroupWeight: 50,
          internalMonthlyIndex: { '2025-01': 100, '2026-12': 100, '2027-01': 100 },
          internalMonthlyPrice: { '2025-01': 10, '2026-12': 10, '2027-01': 10 },
        },
      ]
    );

    expect(result.chainLinkYears).toEqual([]);
    // Exact fixed-base Laspeyres: 0.5*220 + 0.5*100 = 160 (NOT re-weighted 157.5)
    expect(result.indexByPeriod['2027-01']).toBeCloseTo(160, 8);
    expect(result.latestActiveWeights).toEqual({ core_a: 50, core_b: 50 });
  });

  it('exposes stagedChainSeriesCount > 0 on production report ready for 2027-01 linking', () => {
    const report = computeIndexReport('student_budget');
    expect(report.stagedChainSeriesCount).toBeGreaterThanOrEqual(15);
  });

  it('falls back to internalMonthlyIndex when a core item lacks price at link month and stays chained in 2028 if chained items drop out', () => {
    const result = computeChainLinkedGroupIndex(
      ['2025-01', '2026-12', '2027-01', '2027-12', '2028-01', '2028-02'],
      [
        {
          id: 'core_idx_only',
          inIndex: true,
          intraGroupWeight: 100,
          internalMonthlyIndex: {
            '2025-01': 100,
            '2026-12': 120,
            '2027-01': 120,
            '2027-12': 132,
            '2028-01': 132,
            '2028-02': 145.2,
          },
          internalMonthlyPrice: {},
        },
        {
          id: 'temp_2027_live',
          inIndex: false,
          intraGroupWeight: 0,
          chainFromPeriod: '2027-01',
          chainWeight: 100,
          internalMonthlyIndex: { '2026-12': 100, '2027-01': 100 },
          internalMonthlyPrice: { '2026-12': 50, '2027-01': 60 },
        },
      ]
    );

    expect(result.chainLinkYears).toEqual([2027, 2028]);
    expect(result.indexByPeriod['2027-01']).toBeCloseTo(132, 8);
    expect(result.indexByPeriod['2028-01']).toBeCloseTo(result.indexByPeriod['2027-12'], 8);
    expect(result.indexByPeriod['2028-02']).toBeCloseTo(result.indexByPeriod['2027-12'] * 1.1, 8);
  });
});

describe('SurveyPage Turkish thousands & decimal amount parser (Issue #27)', () => {
  it('parses Turkish thousands separators (6.500 -> 6500) and decimals without 1000x shrinkage', () => {
    expect(parseAmountInput('6.500')).toBe(6500);
    expect(parseAmountInput('12.500,75')).toBe(12500.75);
    expect(parseAmountInput('1.234.567')).toBe(1234567);
    expect(parseAmountInput('6 500')).toBe(6500);
    expect(parseAmountInput('150,50')).toBe(150.5);
    expect(parseAmountInput('150.50')).toBe(150.5);
    expect(parseAmountInput('6500')).toBe(6500);
    expect(parseAmountInput('')).toBe(0);
    expect(parseAmountInput('0')).toBe(0);
    expect(Number.isNaN(parseAmountInput('abc'))).toBe(true);
    expect(Number.isNaN(parseAmountInput('1.2.3'))).toBe(true);
  });

  it('formats display numbers cleanly on blur with Turkish thousands grouping', () => {
    expect(formatAmountInputDisplay(6500)).toBe('6.500');
    expect(formatAmountInputDisplay(12500.5)).toBe('12.500,50');
    expect(formatAmountInputDisplay(0)).toBe('');
    expect(formatAmountInputDisplay(Number.NaN)).toBe('');
  });
});

describe('Runtime dataset validation & lazy itemRegistry/indexEngine guards', () => {
  it('validates observation confidence in mapObservations and rejects invalid values', () => {
    const valid = mapObservations([
      { date: '2026-02-01', price: 120, confidence: 'verified' },
      { date: '2026-01-01', price: 100, confidence: 'community_reported' },
    ]);
    expect(valid.map((o) => o.date)).toEqual(['2026-01-01', '2026-02-01']);
    expect(valid[0].confidence).toBe('community_reported');

    expect(() =>
      mapObservations([{ date: '2026-01-01', price: 100, confidence: 'unverified_guess' }])
    ).toThrow(/Invalid observation confidence/i);
    expect(() =>
      mapObservations([{ date: '2026-01-01', price: 100, confidence: '' }])
    ).toThrow(/Invalid observation confidence/i);
    expect(() =>
      mapObservations([{ date: '2026-01-01', price: 100, confidence: null }])
    ).toThrow(/Invalid observation confidence/i);
  });

  it('throws at call-time (not module-load) when prices, webtufe, survey datasets, or raw items are invalid', () => {
    const emptyChains: WebTufeChainIndices = { food: {}, apparel: {}, comms: {}, alctob: {} };

    expect(() =>
      buildAllItemDefinitions(emptyChains, { prices: { categories: {} } })
    ).toThrow(/Invalid prices\.json/i);

    expect(() =>
      buildAllItemDefinitions(emptyChains, { webtufe: { invalid: true } })
    ).toThrow(/Invalid webtufe_and_weights\.json/i);

    expect(() =>
      findRawItem({ categories: { sok_market: { items: [] } } }, 'sok_market', 'missing_sku')
    ).toThrow(/Missing dataset item: sok_market\.missing_sku/);

    expect(() =>
      computeIndexReport('student_budget', { pricesDataset: { invalid: true } })
    ).toThrow(/Invalid prices\.json/i);

    expect(() =>
      computeIndexReport('student_budget', { webtufeDataset: { invalid: true } })
    ).toThrow(/Invalid webtufe_and_weights\.json/i);

    expect(() =>
      computeIndexReport('student_budget', { surveyWeightsDataset: { status: 'broken' } })
    ).toThrow(/Invalid survey\/weights\.json/i);

    // Valid prices schema missing one required catalog item raises at computeIndexReport call time
    const truncatedPrices = structuredClone(pricesJson) as {
      categories: Record<string, { items?: Array<{ id: string }> }>;
    };
    truncatedPrices.categories.sok_market.items = (
      truncatedPrices.categories.sok_market.items ?? []
    ).filter((it) => it.id !== 'sok_evin_aycicek_1l');

    expect(() =>
      computeIndexReport('student_budget', { pricesDataset: truncatedPrices })
    ).toThrow(/Missing dataset item: sok_market\.sok_evin_aycicek_1l/);

    // Valid webtufe schema missing a required TUIK group weight raises at computeIndexReport call time
    const brokenTuik = structuredClone(webtufeJson) as {
      tuik_2026_weights: Record<string, unknown>;
    };
    delete brokenTuik.tuik_2026_weights.gida_alkolsuz;
    expect(() =>
      computeIndexReport('student_budget', { webtufeDataset: brokenTuik })
    ).toThrow(/tuik_2026_weights\.gida_alkolsuz/);
  });
});

describe('Group-level weight vintage & non-retrospective annual December chain-linking (METHODOLOGY §4.3.4)', () => {
  const syntheticActiveWeights: Record<string, number> = {
    gida: 30,
    ulastirma: 5,
    barinma: 15,
    yemekhane_kafe: 25,
    giyim: 5,
    spor_kultur: 5,
    iletisim: 5,
    alkol_tutun: 5,
    egitim: 5,
  };

  it('defaults weightEffectiveFrom to the January following latestPeriod when omitted, and honors explicit weight_effective_from', () => {
    expect(nextJanuaryAfter('2026-12')).toBe('2027-01');
    expect(nextJanuaryAfter('2026-06')).toBe('2027-01');
    expect(nextJanuaryAfter('2027-03')).toBe('2028-01');

    const defaultEff = resolveStudentWeights(
      {
        status: 'active',
        response_count: 64,
        min_responses: 50,
        weights: syntheticActiveWeights,
      },
      '2026-12'
    );
    expect(defaultEff.weightEffectiveFrom).toBe('2027-01');
    expect(defaultEff.weightSource.detailLabel).toContain('2027-01');

    const explicitEff = resolveStudentWeights(
      {
        status: 'active',
        response_count: 64,
        min_responses: 50,
        weight_effective_from: '2026-01',
        weights: syntheticActiveWeights,
      },
      '2026-12'
    );
    expect(explicitEff.weightEffectiveFrom).toBe('2026-01');
    expect(explicitEff.weightSource.detailLabel).toContain('2026-01');
  });

  it('preserves zero retrospective revision, zero January jump, and exact Ribe YoY additivity in computeChainedHeadlineIndex', () => {
    const periods = [
      '2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06',
      '2025-07', '2025-08', '2025-09', '2025-10', '2025-11', '2025-12',
      '2026-01', '2026-02', '2026-12', '2027-01', '2027-02',
    ];
    const baseWeights: Record<GroupId, number> = {
      gida: 20, ulastirma: 10, barinma: 30, yemekhane_kafe: 15,
      giyim: 10, spor_kultur: 3, bilgi_iletisim: 3, alkol_tutun: 5, egitim_kampus: 4,
    };
    const newWeights: Record<GroupId, number> = {
      gida: 40, ulastirma: 5, barinma: 10, yemekhane_kafe: 20,
      giyim: 5, spor_kultur: 5, bilgi_iletisim: 5, alkol_tutun: 5, egitim_kampus: 5,
    };

    const groupIndices = {} as Record<GroupId, Record<string, number>>;
    const groupOrder: GroupId[] = [
      'gida', 'ulastirma', 'barinma', 'yemekhane_kafe',
      'giyim', 'spor_kultur', 'bilgi_iletisim', 'alkol_tutun', 'egitim_kampus',
    ];
    for (const gid of groupOrder) {
      groupIndices[gid] = {};
      for (const p of periods) {
        if (p <= '2025-12') {
          const monthNum = Number.parseInt(p.slice(5, 7), 10);
          // Divergent 2025 levels: barinma rises fast (200 by Dec), gida stays flat (100)
          groupIndices[gid][p] = gid === 'barinma' ? 100 + (monthNum - 1) * (100 / 11) : 100;
        } else if (p === '2026-01') {
          // Flat Dec->Jan for EVERY group to verify ZERO level jump on weight switch!
          groupIndices[gid][p] = groupIndices[gid]['2025-12'];
        } else if (p === '2026-02') {
          // Only gida rises +10% in Feb 2026 -> headline must rise by +4.00% (new weight 40%, not old 20%!)
          groupIndices[gid][p] =
            gid === 'gida' ? groupIndices[gid]['2026-01'] * 1.1 : groupIndices[gid]['2026-01'];
        } else if (p === '2026-12') {
          groupIndices[gid][p] = groupIndices[gid]['2026-02'];
        } else if (p === '2027-01') {
          // Flat Dec->Jan across second chain boundary
          groupIndices[gid][p] = groupIndices[gid]['2026-12'];
        } else {
          // +10% across all groups in 2027-02
          groupIndices[gid][p] = groupIndices[gid]['2027-01'] * 1.1;
        }
      }
    }

    const proxyOnly = computeChainedHeadlineIndex(periods, groupIndices, baseWeights, baseWeights, null);
    const chained = computeChainedHeadlineIndex(periods, groupIndices, baseWeights, newWeights, '2026-01');

    // 1. Historical series (< 2026-01) is BIT-FOR-BIT identical (no retrospective revision)
    for (const p of periods.filter((x) => x < '2026-01')) {
      expect(chained.indexByPeriod[p]).toBe(proxyOnly.indexByPeriod[p]);
    }
    // 2025-12: 0.30*200 + 0.70*100 = 130.0
    expect(chained.indexByPeriod['2025-12']).toBeCloseTo(130, 8);

    // 2. Zero jump at January 2026 link (even though barinma weight dropped from 30% -> 10%!)
    expect(chained.indexByPeriod['2026-01']).toBeCloseTo(130, 8);

    // 3. Feb 2026 uses NEW gida weight (40%), so +10% in gida raises headline by +4.0% => 135.2
    expect(chained.indexByPeriod['2026-02']).toBeCloseTo(130 * 1.04, 8);

    // 4. Second annual December chain boundary (2026-12 -> 2027-01) is also continuous
    expect(chained.indexByPeriod['2027-01']).toBeCloseTo(chained.indexByPeriod['2026-12'], 8);
    expect(chained.indexByPeriod['2027-02']).toBeCloseTo(chained.indexByPeriod['2026-12'] * 1.1, 8);
    expect(chained.chainLinkYears).toEqual([2026, 2027]);

    // 5. Exact Ribe additive YoY decomposition on 2026-01 and 2026-02
    for (const p of ['2026-01', '2026-02']) {
      const idxT = periods.indexOf(p);
      const prevY = periods[idxT - 12];
      const expectedYoY = (chained.indexByPeriod[p] / chained.indexByPeriod[prevY] - 1) * 100;
      const sumContrib = Object.values(chained.groupYoYContribByPeriod[p]).reduce<number>(
        (acc, v) => acc + (v ?? 0),
        0
      );
      expect(sumContrib).toBeCloseTo(expectedYoY, 8);
    }
  });

  it('keeps historical 2025 series unchanged and preserves additivity in computeIndexReport with synthetic active survey payload', () => {
    const collectingReport = computeIndexReport('student_budget', {
      surveyWeightsDataset: {
        schema_version: 1,
        generated_at: '2026-12-30T00:00:00Z',
        response_count: 8,
        min_responses: 50,
        status: 'collecting',
        weights: null,
      },
    });

    // Active payload WITHOUT weight_effective_from -> defaults to 2027-01 (after 2026-12),
    // leaving entire 2025-01..2026-12 history untouched.
    const futureActiveReport = computeIndexReport('student_budget', {
      surveyWeightsDataset: {
        schema_version: 1,
        generated_at: '2026-12-30T00:00:00Z',
        response_count: 75,
        min_responses: 50,
        status: 'active',
        weights: syntheticActiveWeights,
      },
    });
    expect(futureActiveReport.weightSource.status).toBe('active');
    expect(futureActiveReport.headlineSeries.map((p) => p.index)).toEqual(
      collectingReport.headlineSeries.map((p) => p.index)
    );

    // Active payload effective from 2026-01 -> 2025-01..2025-12 MUST remain identical,
    // 2026-01..2026-12 chains via 2025-12 with exact YoY and subgroup additivity!
    const chained2026Report = computeIndexReport('student_budget', {
      surveyWeightsDataset: {
        schema_version: 1,
        generated_at: '2026-12-30T00:00:00Z',
        response_count: 75,
        min_responses: 50,
        status: 'active',
        weight_effective_from: '2026-01',
        weights: syntheticActiveWeights,
      },
    });

    expect(chained2026Report.chainLinkYears).toContain(2026);
    expect(chained2026Report.weightSource.status).toBe('active');

    // Every 2025 period is strictly unchanged (zero retrospective revision)
    const collecting2025 = collectingReport.headlineSeries.filter((p) => p.period < '2026-01');
    const chained2025 = chained2026Report.headlineSeries.filter((p) => p.period < '2026-01');
    expect(chained2025.map((p) => p.index)).toEqual(collecting2025.map((p) => p.index));
    expect(chained2025.map((p) => p.yoy)).toEqual(collecting2025.map((p) => p.yoy));

    // 2026-12 differs because active survey weights took effect from 2026-01
    expect(chained2026Report.latestIndex).not.toBe(collectingReport.latestIndex);

    // Exact additive YoY contribution invariant holds for EVERY 2026 display month
    for (const pt of chained2026Report.headlineSeries) {
      if (pt.yoy === null) continue;
      const contribSum = Object.values(pt.groupYoYContrib).reduce<number>(
        (acc, v) => acc + (v ?? 0),
        0
      );
      expect(Math.abs(contribSum - pt.yoy)).toBeLessThanOrEqual(0.05);
    }

    // Subgroup headlineYoYContrib sums to parent groupYoYContrib across all 9 groups
    for (const g of chained2026Report.groups) {
      const parentContrib = chained2026Report.latestHeadline.groupYoYContrib[g.id];
      expect(parentContrib).not.toBeNull();
      const subSum = g.subgroups.reduce((acc, sg) => acc + (sg.headlineYoYContrib ?? 0), 0);
      expect(Math.abs(subSum - (parentContrib as number))).toBeLessThanOrEqual(0.06);
    }
  });
});

describe('Headline benchmark YoY & MoM coverage from 2025-01', () => {
  const report = computeIndexReport('student_budget');

  it('exposes continuous official TÜİK YoY and MoM from 2025-01 through 2026-11 without gaps', () => {
    const jan2025 = report.headlineSeries.find((pt) => pt.period === '2025-01');
    expect(jan2025).toBeDefined();
    expect(jan2025?.index).toBe(100);
    expect(jan2025?.tuikIndex2025).toBe(100);
    expect(jan2025?.webtufeIndex2025).toBe(100);
    expect(jan2025?.tuikYoY).toBe(42.12);
    expect(jan2025?.tuikMoM).toBe(5.03);

    const officialTuikSpan = report.headlineSeries.filter(
      (pt) => pt.period >= '2025-01' && pt.period <= '2026-11'
    );
    expect(officialTuikSpan).toHaveLength(23);
    for (const pt of officialTuikSpan) {
      expect(pt.tuikYoY).not.toBeNull();
      expect(Number.isFinite(pt.tuikYoY as number)).toBe(true);
      expect(pt.tuikMoM).not.toBeNull();
      expect(Number.isFinite(pt.tuikMoM as number)).toBe(true);
    }

    // Spot-check key official 2025 TÜİK annual rates
    const byPeriod = new Map(report.headlineSeries.map((pt) => [pt.period, pt]));
    expect(byPeriod.get('2025-02')?.tuikYoY).toBe(39.05);
    expect(byPeriod.get('2025-06')?.tuikYoY).toBe(35.05);
    expect(byPeriod.get('2025-09')?.tuikYoY).toBe(33.29);
    expect(byPeriod.get('2025-11')?.tuikYoY).toBe(31.07);
    expect(byPeriod.get('2025-12')?.tuikYoY).toBe(30.89);
  });

  it('keeps Web TÜFE YoY null before its first 12-month window (2025-12) and contiguous from 2025-12 onward', () => {
    const preLaunchWindow = report.headlineSeries.filter((pt) => pt.period < '2025-12');
    expect(preLaunchWindow).toHaveLength(11);
    for (const pt of preLaunchWindow) {
      expect(pt.webtufeYoY).toBeNull();
    }

    const wtYoYSpan = report.headlineSeries.filter((pt) => pt.period >= '2025-12');
    expect(wtYoYSpan.length).toBeGreaterThanOrEqual(13);
    expect(wtYoYSpan[0].period).toBe('2025-12');
    expect(wtYoYSpan[0].webtufeYoY).toBe(33.2);
    for (const pt of wtYoYSpan) {
      expect(pt.webtufeYoY).not.toBeNull();
      expect(Number.isFinite(pt.webtufeYoY as number)).toBe(true);
    }
  });

  it('does not pollute Web TÜFE chain item observations with undefined MoM notes from 2025-01 anchor row', () => {
    const wtItems = report.allItems.filter((item) => item.seriesMode.startsWith('webtufe_'));
    expect(wtItems.length).toBeGreaterThanOrEqual(4);
    for (const item of wtItems) {
      for (const obs of item.observations) {
        expect(obs.note ?? '').not.toContain('undefined');
      }
      expect(item.observations[0]?.date.slice(0, 7)).toBe('2025-02');
    }
  });
});
