import { describe, expect, it } from 'vitest';
import type { ConfidenceLevel } from '../src/types';
import {
  confidenceBadgeMeta,
  formatAxisNumber,
  formatAxisPct,
  formatDateTR,
  formatNumber,
  formatPct,
  formatPeriodFull,
  formatPeriodShort,
  formatPoints,
  formatTRY,
  getPreviousPeriod,
} from '../src/utils/format';

describe('getPreviousPeriod', () => {
  it('returns the immediately preceding calendar month and rolls January back to previous December', () => {
    expect(getPreviousPeriod('2026-12')).toBe('2026-11');
    expect(getPreviousPeriod('2026-02')).toBe('2026-01');
    expect(getPreviousPeriod('2025-01')).toBe('2024-12');
    expect(getPreviousPeriod('2027-01')).toBe('2026-12');
  });

  it('returns null for missing or malformed period strings', () => {
    expect(getPreviousPeriod(null)).toBeNull();
    expect(getPreviousPeriod(undefined)).toBeNull();
    expect(getPreviousPeriod('')).toBeNull();
    expect(getPreviousPeriod('2025')).toBeNull();
    expect(getPreviousPeriod('2025-00')).toBeNull();
    expect(getPreviousPeriod('2025-13')).toBeNull();
    expect(getPreviousPeriod('25-05')).toBeNull();
    expect(getPreviousPeriod('invalid')).toBeNull();
  });
});

describe('formatPeriodShort', () => {
  it('formats all 12 Turkish months with 2-digit year', () => {
    const expected: Array<[string, string]> = [
      ['2025-01', 'Oca 25'],
      ['2025-02', 'Şub 25'],
      ['2025-03', 'Mar 25'],
      ['2025-04', 'Nis 25'],
      ['2025-05', 'May 25'],
      ['2025-06', 'Haz 25'],
      ['2025-07', 'Tem 25'],
      ['2025-08', 'Ağu 25'],
      ['2025-09', 'Eyl 25'],
      ['2025-10', 'Eki 25'],
      ['2025-11', 'Kas 25'],
      ['2026-12', 'Ara 26'],
    ];
    for (const [period, label] of expected) {
      expect(formatPeriodShort(period)).toBe(label);
    }
  });

  it('handles missing, malformed, and out-of-range period strings gracefully', () => {
    expect(formatPeriodShort(null)).toBe('—');
    expect(formatPeriodShort(undefined)).toBe('—');
    expect(formatPeriodShort('')).toBe('—');
    expect(formatPeriodShort('2025')).toBe('—');
    expect(formatPeriodShort('invalid')).toBe('—');
    expect(formatPeriodShort('2025-')).toBe('—');
    expect(formatPeriodShort('-01')).toBe('—');
    expect(formatPeriodShort('25-01')).toBe('—');
    expect(formatPeriodShort('2025-13')).toBe('13 25');
    expect(formatPeriodShort('2025-00')).toBe('00 25');
    expect(formatPeriodShort('2025-xx')).toBe('xx 25');
  });
});

describe('formatPeriodFull', () => {
  it('formats all 12 full Turkish month names with 4-digit year', () => {
    const expected: Array<[string, string]> = [
      ['2025-01', 'Ocak 2025'],
      ['2025-02', 'Şubat 2025'],
      ['2025-03', 'Mart 2025'],
      ['2025-04', 'Nisan 2025'],
      ['2025-05', 'Mayıs 2025'],
      ['2025-06', 'Haziran 2025'],
      ['2025-07', 'Temmuz 2025'],
      ['2025-08', 'Ağustos 2025'],
      ['2025-09', 'Eylül 2025'],
      ['2025-10', 'Ekim 2025'],
      ['2025-11', 'Kasım 2025'],
      ['2026-12', 'Aralık 2026'],
    ];
    for (const [period, label] of expected) {
      expect(formatPeriodFull(period)).toBe(label);
    }
  });

  it('handles missing, malformed, and out-of-range period strings gracefully', () => {
    expect(formatPeriodFull(null)).toBe('—');
    expect(formatPeriodFull(undefined)).toBe('—');
    expect(formatPeriodFull('')).toBe('—');
    expect(formatPeriodFull('2025')).toBe('—');
    expect(formatPeriodFull('invalid')).toBe('—');
    expect(formatPeriodFull('2025-')).toBe('—');
    expect(formatPeriodFull('2025-13')).toBe('13 2025');
    expect(formatPeriodFull('2025-00')).toBe('00 2025');
    expect(formatPeriodFull('2026-ab')).toBe('ab 2026');
  });
});

describe('formatDateTR', () => {
  it('formats ISO YYYY-MM-DD and YYYY-MM strings in Turkish', () => {
    expect(formatDateTR('2025-01-05')).toBe('5 Oca 2025');
    expect(formatDateTR('2026-08-24')).toBe('24 Ağu 2026');
    expect(formatDateTR('2026-12-31')).toBe('31 Ara 2026');
    expect(formatDateTR('2025-03')).toBe('Mar 2025');
    expect(formatDateTR('2025-02')).toBe('Şub 2025');
  });

  it('handles missing, malformed, and invalid date strings gracefully', () => {
    expect(formatDateTR(null)).toBe('—');
    expect(formatDateTR(undefined)).toBe('—');
    expect(formatDateTR('')).toBe('—');
    expect(formatDateTR('invalid')).toBe('—');
    expect(formatDateTR('2025')).toBe('—');
    expect(formatDateTR('2025-01-xx')).toBe('—');
    expect(formatDateTR('2025-01-00')).toBe('—');
    expect(formatDateTR('2025-01-32')).toBe('—');
    expect(formatDateTR('2025-13-07')).toBe('7 13 2025');
    expect(formatDateTR('2025-99')).toBe('99 2025');
  });
});

describe('formatPct', () => {
  it('formats Turkish percentages with sign, precision, and zero-threshold normalization', () => {
    expect(formatPct(34.567, 2)).toBe('%34,57');
    expect(formatPct(34.567, 2, true)).toBe('+%34,57');
    expect(formatPct(-2.3, 2)).toBe('-%2,30');
    expect(formatPct(-2.3, 2, true)).toBe('-%2,30');
    expect(formatPct(1234.5, 1, false)).toBe('%1.234,5');
    expect(formatPct(0, 2, true)).toBe('%0,00');
    expect(formatPct(-0.001, 2, true)).toBe('%0,00');
    expect(formatPct(0.04, 1, true)).toBe('%0,0');
  });

  it('returns em-dash for null, undefined, NaN, Infinity, and -Infinity', () => {
    expect(formatPct(null)).toBe('—');
    expect(formatPct(undefined)).toBe('—');
    expect(formatPct(Number.NaN)).toBe('—');
    expect(formatPct(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatPct(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('formatPoints', () => {
  it('formats signed Turkish contribution points in full and compact modes without double-sign artifacts', () => {
    expect(formatPoints(1.25, 2)).toBe('+1,25 puan');
    expect(formatPoints(-0.45, 2)).toBe('-0,45 puan');
    expect(formatPoints(-0.45, 2)).not.toContain('+-');
    expect(formatPoints(0, 2)).toBe('0,00 puan');
    expect(formatPoints(-0.001, 2)).toBe('0,00 puan');
    expect(formatPoints(12.34, 1)).toBe('+12,3 puan');
    expect(formatPoints(1.25, 2, true)).toBe('+1,25 p');
    expect(formatPoints(-0.45, 2, true)).toBe('-0,45 p');
    expect(formatPoints(-0.001, 2, true)).toBe('0,00 p');
  });

  it('returns em-dash for null, undefined, NaN, Infinity, and -Infinity', () => {
    expect(formatPoints(null)).toBe('—');
    expect(formatPoints(undefined)).toBe('—');
    expect(formatPoints(Number.NaN)).toBe('—');
    expect(formatPoints(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatPoints(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('formatNumber', () => {
  it('formats numbers with Turkish grouping, precision, and -0 threshold normalization', () => {
    expect(formatNumber(1234.56)).toBe('1.234,6');
    expect(formatNumber(100, 2)).toBe('100,00');
    expect(formatNumber(0, 1)).toBe('0,0');
    expect(formatNumber(-0, 1)).toBe('0,0');
    expect(formatNumber(-0.001, 2)).toBe('0,00');
    expect(formatNumber(-0.04, 1)).toBe('0,0');
    expect(formatNumber(-0.4, 0)).toBe('0');
    expect(formatNumber(-42.35, 2)).toBe('-42,35');
    expect(formatNumber(9876543, 0)).toBe('9.876.543');
  });

  it('returns em-dash for null, undefined, NaN, Infinity, and -Infinity', () => {
    expect(formatNumber(null)).toBe('—');
    expect(formatNumber(undefined)).toBe('—');
    expect(formatNumber(Number.NaN)).toBe('—');
    expect(formatNumber(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatNumber(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('formatAxisPct', () => {
  it('formats Turkish chart Y-axis percentage ticks with sign before % and comma decimals', () => {
    expect(formatAxisPct(0)).toBe('%0');
    expect(formatAxisPct(-0)).toBe('%0');
    expect(formatAxisPct(-0.01)).toBe('%0');
    expect(formatAxisPct(4)).toBe('%4');
    expect(formatAxisPct(40)).toBe('%40');
    expect(formatAxisPct(-2)).toBe('-%2');
    expect(formatAxisPct(-1.5)).toBe('-%1,5');
    expect(formatAxisPct(2.5)).toBe('%2,5');
    expect(formatAxisPct(1250)).toBe('%1.250');
  });

  it('returns em-dash for invalid values', () => {
    expect(formatAxisPct(null)).toBe('—');
    expect(formatAxisPct(undefined)).toBe('—');
    expect(formatAxisPct(Number.NaN)).toBe('—');
    expect(formatAxisPct(Number.POSITIVE_INFINITY)).toBe('—');
  });
});

describe('formatAxisNumber', () => {
  it('formats Turkish chart Y-axis index numbers with grouping and comma decimals', () => {
    expect(formatAxisNumber(0)).toBe('0');
    expect(formatAxisNumber(-0)).toBe('0');
    expect(formatAxisNumber(-0.01)).toBe('0');
    expect(formatAxisNumber(100)).toBe('100');
    expect(formatAxisNumber(125.5)).toBe('125,5');
    expect(formatAxisNumber(1200)).toBe('1.200');
  });

  it('returns em-dash for invalid values', () => {
    expect(formatAxisNumber(null)).toBe('—');
    expect(formatAxisNumber(undefined)).toBe('—');
    expect(formatAxisNumber(Number.NaN)).toBe('—');
    expect(formatAxisNumber(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('formatTRY', () => {
  it('formats integer TRY amounts without decimals, fractional amounts with 2 decimals, and normalizes -0', () => {
    expect(formatTRY(0)).toBe('0 ₺');
    expect(formatTRY(-0)).toBe('0 ₺');
    expect(formatTRY(-0.0004)).toBe('0 ₺');
    expect(formatTRY(-0.002)).toBe('0,00 ₺');
    expect(formatTRY(150)).toBe('150 ₺');
    expect(formatTRY(6500)).toBe('6.500 ₺');
    expect(formatTRY(150.0004)).toBe('150 ₺');
    expect(formatTRY(150.5)).toBe('150,50 ₺');
    expect(formatTRY(12500.75)).toBe('12.500,75 ₺');
    expect(formatTRY(150.002)).toBe('150,00 ₺');
    expect(formatTRY(-45)).toBe('-45 ₺');
    expect(formatTRY(-45.25)).toBe('-45,25 ₺');
  });

  it('returns em-dash for null, undefined, NaN, Infinity, and -Infinity', () => {
    expect(formatTRY(null)).toBe('—');
    expect(formatTRY(undefined)).toBe('—');
    expect(formatTRY(Number.NaN)).toBe('—');
    expect(formatTRY(Number.POSITIVE_INFINITY)).toBe('—');
    expect(formatTRY(Number.NEGATIVE_INFINITY)).toBe('—');
  });
});

describe('confidenceBadgeMeta', () => {
  it('returns Turkish badge metadata for every ConfidenceLevel and unknown fallbacks', () => {
    const expectedByLevel: Record<ConfidenceLevel, string> = {
      verified: 'Resmi / Doğrulanmış',
      webtufe: 'Web TÜFE',
      press_reported: 'Basın / Duyuru',
      catalog_archive: 'Katalog Arşivi',
      community_reported: 'Topluluk / Reddit',
      community_estimate: 'Tahmini Aralık',
    };

    for (const [level, expectedLabel] of Object.entries(expectedByLevel)) {
      const meta = confidenceBadgeMeta(level);
      expect(meta.label).toBe(expectedLabel);
      expect(meta.className.length).toBeGreaterThan(0);
    }

    const unknownMeta = confidenceBadgeMeta('unknown_confidence_tier');
    expect(unknownMeta).toEqual(confidenceBadgeMeta('community_estimate'));
    expect(confidenceBadgeMeta('')).toEqual(confidenceBadgeMeta('community_estimate'));
  });
});
