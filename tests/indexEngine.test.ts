import { describe, expect, it } from 'vitest';
import {
  ACADEMIC_REFERENCES,
  SOFTWARE_DATASET_CITATION,
} from '../src/data/academicCalibration';
import {
  formatAmountInputDisplay,
  parseAmountInput,
} from '../src/components/SurveyPage';
import {
  computeChainLinkedGroupIndex,
  computeIndexReport,
  DISPLAY_START_PERIOD,
  FOOD_OVERLAP_WEIGHT_SHARE,
} from '../src/data/indexEngine';
import { buildAllItemDefinitions } from '../src/data/itemRegistry';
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

    it('aggregates all 9 groups into Web TÜFE-style COICOP subgroups with consistent Laspeyres math', () => {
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

        // For direct/hybrid groups (2025-01=100 base), weighted subgroup indices must match parent group latestIndex
        if (g.id !== 'giyim') {
          const reconstructed = g.subgroups.reduce(
            (acc, sg) => acc + (sg.intraGroupWeight / 100) * sg.latestIndex,
            0
          );
          expect(Math.abs(reconstructed - g.latestIndex)).toBeLessThanOrEqual(0.05);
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
