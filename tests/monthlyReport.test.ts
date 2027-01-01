import { describe, expect, it } from 'vitest';
import { computeIndexReport } from '../src/data/indexEngine';
import {
  buildMonthlyReport,
  buildMonthlyReportCsv,
  FIRST_MONTHLY_REPORT_PERIOD,
  listMonthlyReports,
  sliceIndexReportAtPeriod,
} from '../src/data/monthlyReport';
import type { WeightProfileId } from '../src/types';

describe.each<WeightProfileId>(['student_budget', 'tuik_2026'])(
  'monthlyReport (%s)',
  (profile) => {
    const report = computeIndexReport(profile);
    const list = listMonthlyReports(report);

    it('lists monthly reports in reverse-chronological order starting from 2026-09', () => {
      expect(FIRST_MONTHLY_REPORT_PERIOD).toBe('2026-09');
      expect(list.length).toBeGreaterThanOrEqual(4);
      expect(list[0].period).toBe(report.latestPeriod);
      expect(list[0].isLatest).toBe(true);
      expect(list[list.length - 1].period).toBe('2026-09');

      for (let i = 1; i < list.length; i++) {
        expect(list[i - 1].period > list[i].period).toBe(true);
        expect(list[i].isLatest).toBe(false);
      }
    });

    it('classifies TÜİK-confirmed months as finalized and pending months as preliminary', () => {
      const nov2026 = list.find((r) => r.period === '2026-11');
      expect(nov2026).toBeDefined();
      expect(nov2026?.status).toBe('finalized');
      expect(nov2026?.tuikMoM).not.toBeNull();

      for (const item of list) {
        if (item.status === 'finalized') {
          expect(item.tuikMoM).not.toBeNull();
        }
      }
    });

    it('builds a point-in-time historical bulletin with additive Laspeyres MoM and YoY contributions', () => {
      const detail = buildMonthlyReport(report, '2026-11');
      expect(detail).not.toBeNull();
      if (!detail) return;

      expect(detail.period).toBe('2026-11');
      expect(detail.prevPeriod).toBe('2026-10');
      expect(detail.prevYearPeriod).toBe('2025-11');
      expect(detail.status).toBe('finalized');
      expect(detail.groups).toHaveLength(9);

      // Trailing chart must end strictly at the requested historical period (no future leakage)
      expect(detail.trailingSeries.length).toBeGreaterThan(0);
      expect(detail.trailingSeries.length).toBeLessThanOrEqual(12);
      expect(detail.trailingSeries[detail.trailingSeries.length - 1].period).toBe('2026-11');

      // Navigation links
      expect(detail.prevReportPeriod).toBe('2026-10');
      expect(detail.nextReportPeriod).toBe('2026-12');

      // Exact Laspeyres MoM contribution additivity (±0.05 tolerance for 2-decimal rounding)
      expect(detail.mom).not.toBeNull();
      const momContribSum = detail.groups.reduce((acc, g) => acc + (g.momContrib ?? 0), 0);
      expect(Math.abs(momContribSum - (detail.mom as number))).toBeLessThanOrEqual(0.05);

      // Exact Laspeyres YoY contribution additivity (±0.05 tolerance)
      expect(detail.yoy).not.toBeNull();
      const yoyContribSum = detail.groups.reduce((acc, g) => acc + (g.yoyContrib ?? 0), 0);
      expect(Math.abs(yoyContribSum - (detail.yoy as number))).toBeLessThanOrEqual(0.05);

      // Executive summary is non-empty, cites percentages, and contains no raw TRY prices
      expect(detail.executiveSummary.length).toBeGreaterThanOrEqual(80);
      expect(detail.executiveSummary).toContain('%');
      expect(detail.executiveSummary).not.toContain('₺');
    });

    it('returns null for invalid or out-of-window periods', () => {
      expect(buildMonthlyReport(report, '2024-12')).toBeNull();
      expect(buildMonthlyReport(report, '2025-01')).toBeNull();
      expect(buildMonthlyReport(report, '2026-08')).toBeNull();
      expect(buildMonthlyReport(report, '2099-01')).toBeNull();
      expect(buildMonthlyReport(report, 'not-a-period')).toBeNull();
    });

    it('builds the finalized September 2026 report with period-scoped highlights and navigation', () => {
      const sep = buildMonthlyReport(report, '2026-09');
      expect(sep).not.toBeNull();
      if (!sep) return;

      expect(sep.period).toBe('2026-09');
      expect(sep.prevPeriod).toBe('2026-08');
      expect(sep.prevYearPeriod).toBe('2025-09');
      expect(sep.status).toBe('finalized');
      expect(sep.prevReportPeriod).toBeNull();
      expect(sep.nextReportPeriod).toBe('2026-10');
      expect(sep.highlights).toHaveLength(4);
      expect(sep.executiveSummary.length).toBeGreaterThanOrEqual(80);
      expect(sep.executiveSummary).toContain('%');
      expect(sep.executiveSummary).not.toContain('₺');
    });

    it('exports a valid UTF-8 BOM CSV with header, headline, 9 groups, and subgroups', () => {
      const detail = buildMonthlyReport(report, '2026-11')!;
      const csv = buildMonthlyReportCsv(detail, report);
      expect(csv.startsWith('\uFEFF')).toBe(true);
      const lines = csv.trim().split('\r\n');
      // Header + headline + Web TÜFE + TÜİK + 9 groups + subgroups
      expect(lines.length).toBeGreaterThanOrEqual(1 + 3 + 9 + 20);
      expect(lines[0]).toContain('Aylık Katkı (p)');
      expect(csv).toContain('hütüfe Genel Endeks');
      expect(csv).toContain('TÜİK Resmi');
    });

    it('slices an IndexReport strictly at a historical period without future leakage', () => {
      const sliced = sliceIndexReportAtPeriod(report, '2026-10');
      expect(sliced.latestPeriod).toBe('2026-10');
      expect(sliced.previousYearPeriod).toBe('2025-10');
      expect(sliced.periods[sliced.periods.length - 1]).toBe('2026-10');
      expect(sliced.headlineSeries[sliced.headlineSeries.length - 1].period).toBe('2026-10');
      expect(sliced.displayMonthCount).toBe(sliced.headlineSeries.length);
      expect(sliced.dataQuality.isPreliminary).toBe(false);
      expect(sliced.latestFoodSubgroups).toEqual([]);

      for (const g of sliced.groups) {
        expect(g.series[g.series.length - 1].period).toBe('2026-10');
        for (const sg of g.subgroups) {
          expect(sg.series[sg.series.length - 1].period <= '2026-10').toBe(true);
        }
      }

      // Same-period slice preserves latest period and valid 4 highlights
      const samePeriodSlice = sliceIndexReportAtPeriod(report, report.latestPeriod);
      expect(samePeriodSlice.latestPeriod).toBe(report.latestPeriod);
      expect(samePeriodSlice.headlineHighlights).toHaveLength(4);

      // Historical slice must produce period-scoped highlights (never leaking latestPeriod's daily agenda)
      expect(sliced.headlineHighlights).toHaveLength(4);
      expect(sliced.headlineHighlights).not.toEqual(report.headlineHighlights);
    });
  }
);
