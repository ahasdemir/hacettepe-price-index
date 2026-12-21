import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_REFERENCES,
  SOFTWARE_DATASET_CITATION,
} from '../src/data/academicCalibration';
import {
  computeIndexReport,
  DISPLAY_START_PERIOD,
} from '../src/data/indexEngine';
import type { GroupId, WeightProfileId } from '../src/types';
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
            expect(item.series[0].period).toBe('2025-01');
            expect(item.series[0].index).toBe(100);
          }
        }
      }
    });

    it('reports accurate weightSource metadata while survey is collecting', () => {
      expect(report.weightSource.isProxy).toBe(true);
      expect(report.weightSource.status).toBe('collecting');
      expect(report.weightSource.minResponses).toBe(50);
      expect(report.weightSource.responseCount).toBeGreaterThanOrEqual(0);
      expect(report.weightSource.shortLabel.length).toBeGreaterThan(0);
      expect(report.weightSource.detailLabel.length).toBeGreaterThan(0);
    });

    it('computes dataQuality weight breakdown summing to ~100%', () => {
      const {
        directObservedWeightPct,
        proxyWeightPct,
        communityWeightPct,
        sparseItemsCount,
        isPreliminary,
      } = report.dataQuality;

      expect(Number.isFinite(directObservedWeightPct)).toBe(true);
      expect(Number.isFinite(proxyWeightPct)).toBe(true);
      expect(Number.isFinite(communityWeightPct)).toBe(true);
      expect(directObservedWeightPct).toBeGreaterThanOrEqual(0);
      expect(proxyWeightPct).toBeGreaterThanOrEqual(0);
      expect(communityWeightPct).toBeGreaterThanOrEqual(0);

      const total =
        directObservedWeightPct + proxyWeightPct + communityWeightPct;
      expect(Math.abs(total - 100)).toBeLessThanOrEqual(0.1);
      expect(sparseItemsCount).toBeGreaterThanOrEqual(0);
      expect(typeof isPreliminary).toBe('boolean');
    });

    it('returns at least 4 dynamic headlineHighlights with valid groupId and metric', () => {
      expect(report.headlineHighlights.length).toBeGreaterThanOrEqual(4);
      for (const card of report.headlineHighlights) {
        expect(VALID_GROUP_IDS.has(card.groupId)).toBe(true);
        expect(card.id.trim().length).toBeGreaterThan(0);
        expect(card.kicker.trim().length).toBeGreaterThan(0);
        expect(card.title.trim().length).toBeGreaterThan(0);
        expect(card.metric.trim().length).toBeGreaterThan(0);
        expect(card.detail.trim().length).toBeGreaterThan(0);
      }
    });
  }
);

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
