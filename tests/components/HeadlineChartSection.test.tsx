// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  filterHeadlineChartData,
  filterMonthlyChartData,
  HeadlineChartSection,
} from '../../src/components/HeadlineChartSection';
import { computeIndexReport } from '../../src/data/indexEngine';
import type { HeadlinePoint } from '../../src/types';

const report = computeIndexReport('student_budget');

function makePoint(overrides: Partial<HeadlinePoint>): HeadlinePoint {
  return {
    ...report.headlineSeries[0],
    ...overrides,
  };
}

describe('HeadlineChartSection filter helpers', () => {
  it('retains every period from 2025-01 onward in YoY mode when any YoY series is present', () => {
    const yoyAll = filterHeadlineChartData(report.headlineSeries, 'yoy', 'all');
    expect(yoyAll[0].period).toBe('2025-01');
    expect(yoyAll[0].tuikYoY).toBe(42.12);
    expect(yoyAll[0].webtufeYoY).toBeNull();
    expect(yoyAll.find((pt) => pt.period === '2025-12')?.webtufeYoY).toBe(33.2);
    expect(yoyAll.length).toBe(report.headlineSeries.length);

    // Range slicing in YoY mode
    expect(filterHeadlineChartData(report.headlineSeries, 'yoy', '1y')).toHaveLength(12);
    expect(filterHeadlineChartData(report.headlineSeries, 'yoy', '6m')).toHaveLength(6);
  });

  it('does not drop periods in YoY mode when hütüfe YoY is null but TÜİK or Web TÜFE YoY exists', () => {
    const synthetic: HeadlinePoint[] = [
      makePoint({ period: '2025-01', label: 'Oca 25', yoy: null, tuikYoY: 42.12, webtufeYoY: null }),
      makePoint({ period: '2025-02', label: 'Şub 25', yoy: null, tuikYoY: null, webtufeYoY: null }),
      makePoint({ period: '2025-12', label: 'Ara 25', yoy: null, tuikYoY: null, webtufeYoY: 33.2 }),
      makePoint({ period: '2026-01', label: 'Oca 26', yoy: 39.31, tuikYoY: 30.65, webtufeYoY: 33.11 }),
    ];

    const filtered = filterHeadlineChartData(synthetic, 'yoy', 'all');
    expect(filtered.map((pt) => pt.period)).toEqual(['2025-01', '2025-12', '2026-01']);
  });

  it('does not slice benchmark_2025 mode by 1y/6m range, and slices index mode cleanly', () => {
    expect(filterHeadlineChartData(report.headlineSeries, 'benchmark_2025', '6m')).toHaveLength(
      report.headlineSeries.length
    );
    expect(filterHeadlineChartData(report.headlineSeries, 'index', '1y')).toHaveLength(12);
    expect(filterHeadlineChartData(report.headlineSeries, 'index', '6m')).toHaveLength(6);
  });

  it('retains monthly periods where any MoM series (hütüfe, Web TÜFE, or TÜİK) is non-null', () => {
    const synthetic: HeadlinePoint[] = [
      makePoint({ period: '2025-01', mom: null, tuikMoM: 5.03, webtufeMoM: null }),
      makePoint({ period: '2025-02', mom: null, tuikMoM: null, webtufeMoM: null }),
      makePoint({ period: '2025-03', mom: null, tuikMoM: null, webtufeMoM: 3.45 }),
    ];

    const filtered = filterMonthlyChartData(synthetic, 'all');
    expect(filtered.map((pt) => pt.period)).toEqual(['2025-01', '2025-03']);

    const fullMonthly = filterMonthlyChartData(report.headlineSeries, 'all');
    expect(fullMonthly[0].period).toBe('2025-01');
    expect(fullMonthly[0].tuikMoM).toBe(5.03);
  });
});

describe('HeadlineChartSection component', () => {
  it('switches to YoY mode, shows transparent benchmark start periods, and supports range filters', async () => {
    const user = userEvent.setup();
    render(<HeadlineChartSection report={report} />);

    const modeGroup = screen.getByRole('group', { name: 'Grafik görünümü' });
    const yoyButton = within(modeGroup).getByRole('button', { name: /Yıllık/i });
    await user.click(yoyButton);

    expect(yoyButton).toHaveAttribute('aria-pressed', 'true');
    expect(
      screen.getByRole('heading', {
        level: 3,
        name: /Şekil 1 · hütüfe vs Web TÜFE & TÜİK Yıllık Enflasyon/i,
      })
    ).toBeInTheDocument();

    // Subtitle explicitly states TÜİK starts at Ocak 2025 and Web TÜFE starts at Aralık 2025 (31 Dec 2024 launch)
    expect(
      screen.getByText(/TÜİK Resmi: Ocak 2025\+, Web TÜFE: Aralık 2025\+ \(31 Ara 2024 kuruluş bazı\)/i)
    ).toBeInTheDocument();

    // Legend reflects Web TÜFE YoY start period transparently
    expect(screen.getByText('Web TÜFE (Ara 25+)')).toBeInTheDocument();

    // Range controls become visible in YoY mode
    const rangeGroup = screen.getByRole('group', { name: 'Zaman aralığı' });
    const range1y = within(rangeGroup).getByRole('button', { name: '12 Ay' });
    await user.click(range1y);
    expect(range1y).toHaveAttribute('aria-pressed', 'true');
  });
});
