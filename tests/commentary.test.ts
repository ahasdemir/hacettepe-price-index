import { describe, expect, it } from 'vitest';
import {
  collectAllowedNumbers,
  extractCitedNumbers,
  findUnverifiedNumbers,
  validateDailyHighlights,
  validateMonthlySummaryPair,
} from '../scripts/lib/commentary_validator.mjs';
import {
  resolveDailyHighlights,
  resolveMonthlyExecutiveSummary,
  resolveMonthlyHighlights,
  type EditorialCommentaryDataset,
} from '../src/data/editorialCommentary';
import { computeIndexReport } from '../src/data/indexEngine';

describe('commentary_validator (hallucination & schema guards)', () => {
  const report = computeIndexReport('student_budget');
  const subgroupToGroup = new Map(report.allSubgroups.map((sg) => [sg.id, sg.groupId]));
  const subgroupMetrics = new Map(
    report.allSubgroups.map((sg) => [sg.id, { mom: sg.latestMoM, yoy: sg.latestYoY }])
  );

  it('extracts Turkish percentages and puan figures accurately', () => {
    expect(extractCitedNumbers('Aylık +%2,81 ve yıllık %33,66 artışla 1,42 puan fark oluştu.')).toEqual([
      2.81, 33.66, 1.42,
    ]);
    expect(extractCitedNumbers('Giyim grubu -%2,93 geriledi.')).toEqual([2.93]);
  });

  it('flags unverified / fabricated numbers while allowing exact or rounded dataset numbers', () => {
    const allowed = collectAllowedNumbers({ a: 25.48, b: -2.93, c: 33.66 });
    expect(findUnverifiedNumbers('Yıllık %25,5 ve aylık -%2,9 değişti.', allowed)).toEqual([]);
    expect(findUnverifiedNumbers('Yıllık %99,4 arttı.', allowed)).toEqual([99.4]);
  });

  it('validates 4 well-formed daily highlights spanning >= 3 groups', () => {
    const valid = [
      {
        id: 'food_driver',
        groupId: 'gida',
        subgroupId: 'gida_taze_genel',
        metricKind: 'group_yoy',
        kicker: 'Gıda Baskısı',
        title: 'Gıda ve market grubu yıllık %38,3 artışla endeksi yukarı taşıyor.',
      },
      {
        id: 'transport_pressure',
        groupId: 'ulastirma',
        subgroupId: 'ulastirma_ego',
        metricKind: 'subgroup_yoy',
        kicker: 'Ulaşım Zirvesi',
        title: 'EGO toplu taşıma tarifeleri son 12 ayda %72,9 oranında yükseldi.',
      },
      {
        id: 'apparel_cooling',
        groupId: 'giyim',
        metricKind: 'group_mom',
        kicker: 'Aylık Gerileme',
        title: 'Giyim ve ayakkabı grubu sezon indirimleriyle aylık -%2,9 geriledi.',
      },
      {
        id: 'housing_trend',
        groupId: 'barinma',
        subgroupId: 'barinma_hu_yurt',
        metricKind: 'group_cumulative',
        kicker: 'Barınma Maliyeti',
        title: 'Konut ve barınma grubu Ocak 2025 bazında %76,7 kümülatif artış gösterdi.',
      },
    ];

    const allowed = collectAllowedNumbers([38.3, 72.9, -2.9, 76.7]);
    const res = validateDailyHighlights(valid, {
      subgroupToGroup,
      subgroupMetrics,
      allowedNumbers: allowed,
    });
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.highlights).toHaveLength(4);
    }
  });

  it('rejects highlights containing raw TRY prices, markdown, fabricated numbers, or wrong subgroup parents', () => {
    const bad = [
      {
        id: 'h1',
        groupId: 'gida',
        subgroupId: 'ulastirma_ego', // wrong parent group!
        metricKind: 'subgroup_yoy',
        kicker: 'Hatalı **Kicker**',
        title: 'Fiyat 250 ₺ oldu ve %88,8 arttı.',
      },
      {
        id: 'h2',
        groupId: 'gida',
        metricKind: 'group_yoy',
        kicker: 'Gıda',
        title: 'Gıda grubu yıllık %38,3 seviyesinde seyrediyor.',
      },
      {
        id: 'h3',
        groupId: 'gida',
        metricKind: 'group_mom',
        kicker: 'Gıda',
        title: 'Gıda aylık artışını sürdürüyor ve baskı yaratıyor.',
      },
      {
        id: 'h4',
        groupId: 'gida',
        metricKind: 'group_cumulative',
        kicker: 'Gıda',
        title: 'Gıda kümülatif endeksi yükselmeye devam ediyor.',
      },
    ];

    const res = validateDailyHighlights(bad, {
      subgroupToGroup,
      subgroupMetrics,
      allowedNumbers: collectAllowedNumbers([38.3]),
    });
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(res.errors.some((e) => e.includes('belongs to'))).toBe(true);
      expect(res.errors.some((e) => e.includes('forbidden currency'))).toBe(true);
      expect(res.errors.some((e) => e.includes('unverified number'))).toBe(true);
      expect(res.errors.some((e) => e.includes('3 distinct'))).toBe(true);
    }
  });

  it('validates monthly summary pairs and rejects hallucinated numbers or TRY mentions', () => {
    const allowed = collectAllowedNumbers([1.45, 31.2, 0.73, 30.95]);
    const okRes = validateMonthlySummaryPair(
      {
        student_budget:
          'Aralık döneminde Öğrenci Sepeti aylık %1,45 ve yıllık %31,20 artış kaydetti. Web TÜFE aynı ayda %0,73 olarak gerçekleşirken resmi TÜİK verisi henüz açıklanmadı.',
        tuik_2026:
          'Aralık döneminde TÜİK 2026 ağırlıklı endeks aylık %1,45 düzeyinde seyretti. Yıllık oran %31,20 ile Web TÜFE göstergesinin (%30,95) sınırlı üzerinde kaldı.',
      },
      allowed
    );
    expect(okRes.ok).toBe(true);

    const badRes = validateMonthlySummaryPair(
      {
        student_budget:
          'Aralık ayında endeks %55,5 sıçradı ve ortalama yemek ücreti 150 ₺ seviyesini aştı. Öğrenci bütçesinde sert baskı oluştu.',
        tuik_2026: 'Çok kısa.',
      },
      allowed
    );
    expect(badRes.ok).toBe(false);
  });
});

describe('editorialCommentary runtime resolver', () => {
  const report = computeIndexReport('student_budget');
  const fallback = report.headlineHighlights;

  it('merges valid AI daily agenda with live deterministic metrics when period matches', () => {
    const mockDataset: EditorialCommentaryDataset = {
      schema_version: 1,
      daily_agenda: {
        date: '2027-01-01',
        period: report.latestPeriod,
        highlights: [
          {
            id: 'ai_1',
            groupId: 'gida',
            subgroupId: 'gida_taze_genel',
            metricKind: 'group_yoy',
            kicker: 'Gıda Gündemi',
            title: 'Gıda ve market kalemleri aylık enflasyonun ana sürükleyicisi olmayı sürdürüyor.',
          },
          {
            id: 'ai_2',
            groupId: 'ulastirma',
            subgroupId: 'ulastirma_ego',
            metricKind: 'subgroup_yoy',
            kicker: 'Ulaşım Baskısı',
            title: 'EGO toplu taşıma tarifeleri yıllık bazda en yüksek artışı kaydeden alt grup.',
          },
          {
            id: 'ai_3',
            groupId: 'giyim',
            metricKind: 'group_mom',
            kicker: 'Giyim Gerilemesi',
            title: 'Giyim ve ayakkabı grubu sezon indirimleriyle aylık bazda aşağı yönlü ayrıştı.',
          },
          {
            id: 'ai_4',
            groupId: 'barinma',
            metricKind: 'group_cumulative',
            kicker: 'Barınma Seyri',
            title: 'Konut ve yurt maliyetleri Ocak 2025 tabanına kıyasla yüksek seyrini koruyor.',
          },
        ],
      },
    };

    const resolved = resolveDailyHighlights(
      report.groups,
      report.allSubgroups,
      report.latestPeriod,
      fallback,
      mockDataset
    );
    expect(resolved[0].id).toBe('ai_1');
    expect(resolved[0].kicker).toBe('Gıda Gündemi');
    expect(resolved[0].metric).toContain('%');
    expect(resolved[2].id).toBe('ai_3');
  });

  it('falls back cleanly to deterministic highlights when period mismatches or payload is empty', () => {
    const staleDataset: EditorialCommentaryDataset = {
      schema_version: 1,
      daily_agenda: {
        date: '2026-11-30',
        period: '2026-11',
        highlights: [],
      },
    };
    const resolved = resolveDailyHighlights(
      report.groups,
      report.allSubgroups,
      report.latestPeriod,
      fallback,
      staleDataset
    );
    expect(resolved).toBe(fallback);
  });

  it('resolves monthly executive summary only when period and status match', () => {
    const mockDataset: EditorialCommentaryDataset = {
      schema_version: 1,
      monthly_summaries: {
        '2026-11': {
          period: '2026-11',
          status: 'finalized',
          student_budget:
            'Kasım 2026 döneminde öğrenci sepeti dengeli bir aylık artış sergilerken gıda ve ulaştırma kalemleri manşeti belirledi.',
          tuik_2026:
            'Kasım 2026 döneminde TÜİK 2026 ağırlıklı endeks resmi enflasyonla paralel bir seyir izledi ve yıllık fark daraldı.',
        },
      },
    };

    expect(
      resolveMonthlyExecutiveSummary('2026-11', 'student_budget', 'finalized', 'fallback', mockDataset)
    ).toContain('Kasım 2026 döneminde öğrenci sepeti');

    // Status mismatch (e.g. cached preliminary when period is now finalized) must fall back
    expect(
      resolveMonthlyExecutiveSummary('2026-11', 'student_budget', 'preliminary', 'fallback', mockDataset)
    ).toBe('fallback');
  });

  it('resolves period-specific monthly highlights only when period and status match', () => {
    const mockDataset: EditorialCommentaryDataset = {
      schema_version: 1,
      monthly_summaries: {
        '2026-11': {
          period: '2026-11',
          status: 'finalized',
          highlights: [
            {
              id: 'nov_1',
              groupId: 'spor_kultur',
              metricKind: 'group_mom',
              kicker: 'Kasım Lideri',
              title: 'Spor, dinlence ve kültür grubu kasımda en sert aylık artışı kaydetti.',
            },
            {
              id: 'nov_2',
              groupId: 'gida',
              metricKind: 'group_mom',
              kicker: 'Gıda Etkisi',
              title: 'Gıda ve alkolsüz içecekler kasım enflasyonunun ana sürükleyicisi oldu.',
            },
            {
              id: 'nov_3',
              groupId: 'ulastirma',
              metricKind: 'group_yoy',
              kicker: 'Ulaşım Baskısı',
              title: 'Ulaştırma grubu yıllık bazda en yüksek artış gösteren ana grup olmayı sürdürdü.',
            },
            {
              id: 'nov_4',
              groupId: 'giyim',
              metricKind: 'group_mom',
              kicker: 'Giyim Dengesi',
              title: 'Giyim ve ayakkabı grubunda kasım ayında sınırlı fiyat hareketi izlendi.',
            },
          ],
        },
      },
    };

    const resolved = resolveMonthlyHighlights(
      '2026-11',
      'finalized',
      report.groups,
      report.allSubgroups,
      fallback,
      mockDataset
    );
    expect(resolved[0].id).toBe('nov_1');
    expect(resolved[0].kicker).toBe('Kasım Lideri');

    // Status mismatch falls back cleanly
    const mismatch = resolveMonthlyHighlights(
      '2026-11',
      'preliminary',
      report.groups,
      report.allSubgroups,
      fallback,
      mockDataset
    );
    expect(mismatch).toBe(fallback);
  });
});
