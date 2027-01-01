import { describe, expect, it } from 'vitest';
import pricesJson from '../data/prices.json';
import webtufeJson from '../data/webtufe_and_weights.json';
import {
  computeChainLinkedGroupIndex,
  computeIndexReport,
  computeRibeYoYContribution,
  DISPLAY_START_PERIOD,
  reconstructGroupIndexFromSubgroups,
  resolveItemWeightForYear,
  type ChainLinkItemInput,
} from '../src/data/indexEngine';
import { buildAllItemDefinitions } from '../src/data/itemRegistry';
import { buildMonthlyReport, sliceIndexReportAtPeriod } from '../src/data/monthlyReport';
import { SUBGROUP_SPECS } from '../src/data/subgroupCatalog';
import type { GroupId, WeightProfileId } from '../src/types';

const ALL_GROUP_IDS: GroupId[] = [
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'bilgi_iletisim',
  'alkol_tutun',
  'egitim_kampus',
];

describe('Issue #19 · Fix 1: Explicit Annual Weight Schedule (Zero 2027 Weight Dilution)', () => {
  const allDefs = buildAllItemDefinitions({
    food: {},
    apparel: {},
    comms: {},
    alctob: {},
  });

  const weightSumFor = (groupId: GroupId, year: number, filterIds?: string[]): number =>
    allDefs
      .filter((d) => d.groupId === groupId && (!filterIds || filterIds.includes(d.id)))
      .reduce((sum, d) => sum + resolveItemWeightForYear(d, year), 0);

  const subgroupWeightFor = (subgroupId: string, year: number): number => {
    const spec = SUBGROUP_SPECS.find((s) => s.id === subgroupId);
    if (!spec) throw new Error(`Missing subgroup spec: ${subgroupId}`);
    return weightSumFor(spec.groupId, year, spec.itemIds);
  };

  it('sums active intra-group target weights to exact 100 across all 9 groups in 2025, 2026, 2027, and 2028', () => {
    for (const groupId of ALL_GROUP_IDS) {
      for (const year of [2025, 2026, 2027, 2028]) {
        expect(weightSumFor(groupId, year)).toBe(100);
      }
    }
  });

  it('preserves unaffected subcategory budgets in barinma (dorms, rent, utilities) when Endeksa enters in 2027', () => {
    // 2025-2026 core budgets
    expect(subgroupWeightFor('barinma_hu_yurt', 2026)).toBe(34);
    expect(subgroupWeightFor('barinma_kyk', 2026)).toBe(16);
    expect(subgroupWeightFor('barinma_ozel_yurt', 2026)).toBe(6);
    expect(subgroupWeightFor('barinma_kira', 2026)).toBe(32);
    expect(subgroupWeightFor('barinma_enerji_su', 2026)).toBe(12);

    // 2027 explicit target schedule: zero dilution of dorms or utilities; rent budget stays exact 32
    expect(subgroupWeightFor('barinma_hu_yurt', 2027)).toBe(34);
    expect(subgroupWeightFor('barinma_kyk', 2027)).toBe(16);
    expect(subgroupWeightFor('barinma_ozel_yurt', 2027)).toBe(6);
    expect(subgroupWeightFor('barinma_enerji_su', 2027)).toBe(12);
    expect(subgroupWeightFor('barinma_kira', 2027)).toBe(32);

    // Rent budget reallocated cleanly across BETAM (22) + Endeksa Çankaya (6) + Endeksa Etimesgut (4)
    expect(weightSumFor('barinma', 2027, ['betam_ankara_kira_m2'])).toBe(22);
    expect(weightSumFor('barinma', 2027, ['endeksa_cankaya_kira_m2'])).toBe(6);
    expect(weightSumFor('barinma', 2027, ['endeksa_etimesgut_kira_m2'])).toBe(4);
  });

  it('preserves dining & canteen budgets in yemekhane_kafe while reallocating cafe/dining businesses cleanly to 20', () => {
    expect(subgroupWeightFor('yemekhane_merkez', 2026)).toBe(65);
    expect(subgroupWeightFor('yemekhane_kafe_zincir', 2026)).toBe(20);
    expect(subgroupWeightFor('yemekhane_kantin', 2026)).toBe(15);

    expect(subgroupWeightFor('yemekhane_merkez', 2027)).toBe(65);
    expect(subgroupWeightFor('yemekhane_kafe_zincir', 2027)).toBe(20);
    expect(subgroupWeightFor('yemekhane_kantin', 2027)).toBe(15);
  });

  it('replaces Web TÜFE food proxy with 9 new Cepte Şok items in gida without diluting existing ŞOK staples', () => {
    expect(subgroupWeightFor('gida_yaglar', 2026)).toBe(6);
    expect(subgroupWeightFor('gida_yaglar', 2027)).toBe(6);
    expect(subgroupWeightFor('gida_cay_icecek', 2026)).toBe(5);
    expect(subgroupWeightFor('gida_cay_icecek', 2027)).toBe(5);

    // Web TÜFE proxy drops from 60 -> 35 as 25 pts of direct ŞOK items enter
    expect(weightSumFor('gida', 2026, ['webtufe_gida_genel'])).toBe(60);
    expect(weightSumFor('gida', 2027, ['webtufe_gida_genel'])).toBe(35);
    expect(weightSumFor('gida', 2027)).toBe(100);
  });

  it('preserves tuition & master budgets in egitim_kampus (20%) while admitting OfisGross stationery (30%), SPL, and international/licensing exams', () => {
    expect(subgroupWeightFor('egitim_katki_payi', 2026)).toBe(12);
    expect(subgroupWeightFor('egitim_tezsiz_yl', 2026)).toBe(8);
    expect(subgroupWeightFor('egitim_kirtasiye', 2026)).toBe(0);
    expect(subgroupWeightFor('egitim_yabanci_dil', 2026)).toBe(12);
    expect(subgroupWeightFor('egitim_mesleki_lisans', 2026)).toBe(12);

    expect(subgroupWeightFor('egitim_katki_payi', 2027)).toBe(12);
    expect(subgroupWeightFor('egitim_tezsiz_yl', 2027)).toBe(8);
    expect(subgroupWeightFor('egitim_kirtasiye', 2027)).toBe(30);
    expect(subgroupWeightFor('egitim_yabanci_dil', 2027)).toBe(10);
    expect(subgroupWeightFor('egitim_mesleki_lisans', 2027)).toBe(11);
    expect(
      subgroupWeightFor('egitim_osym_lisansustu', 2027) + subgroupWeightFor('egitim_osym_genel', 2027)
    ).toBe(29);
  });

  it('executes explicit weightsByYear in computeChainLinkedGroupIndex without diluting dorms (54) or utilities (20) when rent stays 26', () => {
    const periods = ['2025-01', '2026-12', '2027-01', '2027-02'];
    const items: ChainLinkItemInput[] = [
      {
        id: 'dorms',
        inIndex: true,
        intraGroupWeight: 54,
        internalMonthlyIndex: { '2025-01': 100, '2026-12': 140, '2027-01': 140, '2027-02': 140 },
        internalMonthlyPrice: { '2025-01': 1000, '2026-12': 1400, '2027-01': 1400, '2027-02': 1400 },
      },
      {
        id: 'utilities',
        inIndex: true,
        intraGroupWeight: 20,
        internalMonthlyIndex: { '2025-01': 100, '2026-12': 120, '2027-01': 120, '2027-02': 120 },
        internalMonthlyPrice: { '2025-01': 500, '2026-12': 600, '2027-01': 600, '2027-02': 600 },
      },
      {
        id: 'betam_rent',
        inIndex: true,
        intraGroupWeight: 26,
        weightsByYear: { 2025: 26, 2027: 16 },
        internalMonthlyIndex: { '2025-01': 100, '2026-12': 150, '2027-01': 150, '2027-02': 165 },
        internalMonthlyPrice: { '2025-01': 200, '2026-12': 300, '2027-01': 300, '2027-02': 330 }, // +10% in 2027-02
      },
      {
        id: 'endeksa_cankaya',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 6,
        weightsByYear: { 2025: 0, 2027: 6 },
        internalMonthlyIndex: { '2026-12': 100, '2027-01': 100, '2027-02': 110 },
        internalMonthlyPrice: { '2026-12': 400, '2027-01': 400, '2027-02': 440 }, // +10% in 2027-02
      },
      {
        id: 'endeksa_etimesgut',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 4,
        weightsByYear: { 2025: 0, 2027: 4 },
        internalMonthlyIndex: { '2026-12': 100, '2027-01': 100, '2027-02': 110 },
        internalMonthlyPrice: { '2026-12': 300, '2027-01': 300, '2027-02': 330 }, // +10% in 2027-02
      },
    ];

    const result = computeChainLinkedGroupIndex(periods, items);
    expect(result.activeWeightsByYear[2026]).toEqual({
      dorms: 54,
      utilities: 20,
      betam_rent: 26,
    });
    expect(result.activeWeightsByYear[2027]).toEqual({
      dorms: 54,
      utilities: 20,
      betam_rent: 16,
      endeksa_cankaya: 6,
      endeksa_etimesgut: 4,
    });

    const sum2027 = Object.values(result.latestActiveWeights).reduce((s, w) => s + w, 0);
    expect(sum2027).toBe(100);

    // 2026-12 fixed Laspeyres: 0.54*140 + 0.20*120 + 0.26*150 = 75.6 + 24 + 39 = 138.6
    expect(result.indexByPeriod['2026-12']).toBeCloseTo(138.6, 8);
    // 2027-01 flat => zero discontinuity
    expect(result.indexByPeriod['2027-01']).toBeCloseTo(138.6, 8);
    // 2027-02: all 3 rent series rise +10% with combined weight EXACTLY 26% (NOT 32.73%!) => +2.6% on 138.6
    expect(result.indexByPeriod['2027-02']).toBeCloseTo(138.6 * 1.026, 8);
  });
});

describe('Issue #19 · Fix 2: Hierarchical Aggregation Consistency & Ribe Two-Part YoY Decomposition', () => {
  it('resolves the exact Issue #19 counterexample (Subgroup A=60, Subgroup B=40 core + 20 chained) with zero discrepancy', () => {
    const periods = ['2025-01', '2026-01', '2026-12', '2027-01'];
    const groupItems: ChainLinkItemInput[] = [
      // Subgroup A: weight 60 in 2025-2026, 50 in 2027 (same 60/120 ratio); 2026-12=150 -> 2027-01=165 (+10%)
      {
        id: 'item_a',
        inIndex: true,
        intraGroupWeight: 60,
        weightsByYear: { 2025: 60, 2027: 50 },
        internalMonthlyIndex: { '2025-01': 100, '2026-01': 120, '2026-12': 150, '2027-01': 165 },
        internalMonthlyPrice: { '2025-01': 100, '2026-01': 120, '2026-12': 150, '2027-01': 165 },
      },
      // Subgroup B: core weight 40 in 2025-2026, 33.333... + 16.666... = 50 in 2027; 2026-12=200 -> 2027-01=220 (+10%)
      {
        id: 'item_b_core',
        inIndex: true,
        intraGroupWeight: 40,
        weightsByYear: { 2025: 40, 2027: 30 },
        internalMonthlyIndex: { '2025-01': 100, '2026-01': 140, '2026-12': 200, '2027-01': 220 },
        internalMonthlyPrice: { '2025-01': 100, '2026-01': 140, '2026-12': 200, '2027-01': 220 },
      },
      {
        id: 'item_b_chained',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 20,
        weightsByYear: { 2025: 0, 2027: 20 },
        internalMonthlyIndex: { '2026-12': 100, '2027-01': 110 },
        internalMonthlyPrice: { '2026-12': 50, '2027-01': 55 }, // +10%
      },
    ];

    const groupRes = computeChainLinkedGroupIndex(periods, groupItems);
    const subARes = computeChainLinkedGroupIndex(periods, [groupItems[0]], 2027, {
      forceChainYears: groupRes.chainLinkYears,
    });
    const subBRes = computeChainLinkedGroupIndex(periods, [groupItems[1], groupItems[2]], 2027, {
      forceChainYears: groupRes.chainLinkYears,
    });

    // 2026-12: 0.6*150 + 0.4*200 = 170.00; 2027-01 (+10% everywhere): 187.00 (NOT 192.50!)
    expect(groupRes.indexByPeriod['2026-12']).toBeCloseTo(170, 8);
    expect(groupRes.indexByPeriod['2027-01']).toBeCloseTo(187, 8);
    expect(subARes.indexByPeriod['2027-01']).toBeCloseTo(165, 8);
    expect(subBRes.indexByPeriod['2027-01']).toBeCloseTo(220, 8);

    const reconstructed = reconstructGroupIndexFromSubgroups(
      [
        {
          id: 'A',
          weight: 50,
          indexAtPeriod: Number(subARes.indexByPeriod['2027-01'].toFixed(2)),
          indexAtLink: Number(subARes.indexByPeriod['2026-12'].toFixed(2)),
        },
        {
          id: 'B',
          weight: 50,
          indexAtPeriod: Number(subBRes.indexByPeriod['2027-01'].toFixed(2)),
          indexAtLink: Number(subBRes.indexByPeriod['2026-12'].toFixed(2)),
        },
      ],
      Number(groupRes.indexByPeriod['2026-12'].toFixed(2))
    );
    expect(Math.abs(reconstructed - groupRes.indexByPeriod['2027-01'])).toBeLessThanOrEqual(0.02);
  });

  it('maintains exact consistency-in-aggregation for multi-item subgroups and brand-new 2027 subgroups across 2025–2028', () => {
    const periods = [
      '2025-01',
      '2026-01',
      '2026-02',
      '2026-12',
      '2027-01',
      '2027-02',
      '2027-12',
      '2028-01',
      '2028-02',
    ];

    // Subgroup A has 2 core items with diverging 2026-12 levels (200 vs 100) and NO new chained items of its own
    // Subgroup B has 1 core item (reduced in 2027)
    // Subgroup C is a BRAND-NEW 2027 subgroup (0 core weight in 2025-2026, 35 in 2027+)
    const groupItems: ChainLinkItemInput[] = [
      {
        id: 'a1',
        inIndex: true,
        intraGroupWeight: 30,
        weightsByYear: { 2025: 30, 2027: 25 },
        internalMonthlyIndex: {
          '2025-01': 100,
          '2026-01': 130,
          '2026-02': 135,
          '2026-12': 200,
          '2027-01': 220,
          '2027-02': 230,
          '2027-12': 260,
          '2028-01': 273,
          '2028-02': 286,
        },
        internalMonthlyPrice: {
          '2025-01': 10,
          '2026-01': 13,
          '2026-02': 13.5,
          '2026-12': 20,
          '2027-01': 22,
          '2027-02': 23,
          '2027-12': 26,
          '2028-01': 27.3,
          '2028-02': 28.6,
        },
      },
      {
        id: 'a2',
        inIndex: true,
        intraGroupWeight: 30,
        weightsByYear: { 2025: 30, 2027: 20 },
        internalMonthlyIndex: {
          '2025-01': 100,
          '2026-01': 100,
          '2026-02': 102,
          '2026-12': 100,
          '2027-01': 105,
          '2027-02': 108,
          '2027-12': 120,
          '2028-01': 120,
          '2028-02': 126,
        },
        internalMonthlyPrice: {
          '2025-01': 50,
          '2026-01': 50,
          '2026-02': 51,
          '2026-12': 50,
          '2027-01': 52.5,
          '2027-02': 54,
          '2027-12': 60,
          '2028-01': 60,
          '2028-02': 63,
        },
      },
      {
        id: 'b1',
        inIndex: true,
        intraGroupWeight: 40,
        weightsByYear: { 2025: 40, 2027: 20 },
        internalMonthlyIndex: {
          '2025-01': 100,
          '2026-01': 115,
          '2026-02': 118,
          '2026-12': 150,
          '2027-01': 156,
          '2027-02': 162,
          '2027-12': 180,
          '2028-01': 189,
          '2028-02': 198,
        },
        internalMonthlyPrice: {
          '2025-01': 100,
          '2026-01': 115,
          '2026-02': 118,
          '2026-12': 150,
          '2027-01': 156,
          '2027-02': 162,
          '2027-12': 180,
          '2028-01': 189,
          '2028-02': 198,
        },
      },
      {
        id: 'c_new_1',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 20,
        weightsByYear: { 2025: 0, 2027: 20 },
        internalMonthlyIndex: { '2026-12': 100, '2027-01': 110, '2027-02': 115, '2027-12': 130, '2028-01': 135, '2028-02': 143 },
        internalMonthlyPrice: { '2026-12': 200, '2027-01': 220, '2027-02': 230, '2027-12': 260, '2028-01': 270, '2028-02': 286 },
      },
      {
        id: 'c_new_2',
        inIndex: false,
        intraGroupWeight: 0,
        chainFromPeriod: '2027-01',
        chainWeight: 15,
        weightsByYear: { 2025: 0, 2027: 15 },
        internalMonthlyIndex: { '2026-12': 100, '2027-01': 104, '2027-02': 108, '2027-12': 116, '2028-01': 120, '2028-02': 124 },
        internalMonthlyPrice: { '2026-12': 25, '2027-01': 26, '2027-02': 27, '2027-12': 29, '2028-01': 30, '2028-02': 31 },
      },
    ];

    const groupRes = computeChainLinkedGroupIndex(periods, groupItems);
    const subA = computeChainLinkedGroupIndex(periods, [groupItems[0], groupItems[1]], 2027, {
      forceChainYears: groupRes.chainLinkYears,
    });
    const subB = computeChainLinkedGroupIndex(periods, [groupItems[2]], 2027, {
      forceChainYears: groupRes.chainLinkYears,
    });
    const subC = computeChainLinkedGroupIndex(periods, [groupItems[3], groupItems[4]], 2027, {
      forceChainYears: groupRes.chainLinkYears,
    });

    // Brand-new subgroup C anchors at 2026-12 = 100 and moves with its items in 2027+
    expect(subC.basePeriod).toBe('2026-12');
    expect(subC.indexByPeriod['2026-12']).toBe(100);
    expect(subC.indexByPeriod['2027-01']).toBeGreaterThan(105);

    // Check exact subgroup-to-group reconstruction in 2026 (fixed), 2027 (chained), and 2028 (2nd chain)
    const recon2026 = reconstructGroupIndexFromSubgroups([
      { id: 'A', weight: 60, indexAtPeriod: subA.indexByPeriod['2026-12'] },
      { id: 'B', weight: 40, indexAtPeriod: subB.indexByPeriod['2026-12'] },
    ]);
    expect(Math.abs(recon2026 - groupRes.indexByPeriod['2026-12'])).toBeLessThanOrEqual(1e-10);

    for (const p of ['2027-01', '2027-02', '2027-12']) {
      const recon2027 = reconstructGroupIndexFromSubgroups(
        [
          { id: 'A', weight: 45, indexAtPeriod: subA.indexByPeriod[p], indexAtLink: subA.indexByPeriod['2026-12'] },
          { id: 'B', weight: 20, indexAtPeriod: subB.indexByPeriod[p], indexAtLink: subB.indexByPeriod['2026-12'] },
          { id: 'C', weight: 35, indexAtPeriod: subC.indexByPeriod[p], indexAtLink: subC.indexByPeriod['2026-12'] },
        ],
        groupRes.indexByPeriod['2026-12']
      );
      expect(Math.abs(recon2027 - groupRes.indexByPeriod[p])).toBeLessThanOrEqual(1e-10);
    }

    for (const p of ['2028-01', '2028-02']) {
      const recon2028 = reconstructGroupIndexFromSubgroups(
        [
          { id: 'A', weight: 45, indexAtPeriod: subA.indexByPeriod[p], indexAtLink: subA.indexByPeriod['2027-12'] },
          { id: 'B', weight: 20, indexAtPeriod: subB.indexByPeriod[p], indexAtLink: subB.indexByPeriod['2027-12'] },
          { id: 'C', weight: 35, indexAtPeriod: subC.indexByPeriod[p], indexAtLink: subC.indexByPeriod['2027-12'] },
        ],
        groupRes.indexByPeriod['2027-12']
      );
      expect(Math.abs(recon2028 - groupRes.indexByPeriod[p])).toBeLessThanOrEqual(1e-10);
    }

    // Verify Ribe two-part YoY contributions sum EXACTLY to parent YoY in 2027-01, 2027-12, and 2028-02!
    const exactYoY202701 =
      ((groupRes.indexByPeriod['2027-01'] / groupRes.indexByPeriod['2026-01']) - 1) * 100;
    const ribe202701Sum =
      computeRibeYoYContribution({
        prevYearWeightShare: 0.6,
        currYearWeightShare: 0.45,
        componentIndexPrevYear: subA.indexByPeriod['2026-01'],
        componentIndexLink: subA.indexByPeriod['2026-12'],
        componentIndexCurr: subA.indexByPeriod['2027-01'],
        parentIndexPrevYear: groupRes.indexByPeriod['2026-01'],
        parentIndexLink: groupRes.indexByPeriod['2026-12'],
      }) +
      computeRibeYoYContribution({
        prevYearWeightShare: 0.4,
        currYearWeightShare: 0.2,
        componentIndexPrevYear: subB.indexByPeriod['2026-01'],
        componentIndexLink: subB.indexByPeriod['2026-12'],
        componentIndexCurr: subB.indexByPeriod['2027-01'],
        parentIndexPrevYear: groupRes.indexByPeriod['2026-01'],
        parentIndexLink: groupRes.indexByPeriod['2026-12'],
      }) +
      computeRibeYoYContribution({
        prevYearWeightShare: 0,
        currYearWeightShare: 0.35,
        componentIndexPrevYear: 100,
        componentIndexLink: subC.indexByPeriod['2026-12'],
        componentIndexCurr: subC.indexByPeriod['2027-01'],
        parentIndexPrevYear: groupRes.indexByPeriod['2026-01'],
        parentIndexLink: groupRes.indexByPeriod['2026-12'],
      });
    expect(ribe202701Sum).toBeCloseTo(exactYoY202701, 10);

    // December-to-December (2027-12 vs 2026-12): Part 1 vanishes, Part 2 sums identically to YoY
    const exactYoY202712 =
      ((groupRes.indexByPeriod['2027-12'] / groupRes.indexByPeriod['2026-12']) - 1) * 100;
    const ribe202712Sum =
      computeRibeYoYContribution({
        prevYearWeightShare: 0.6,
        currYearWeightShare: 0.45,
        componentIndexPrevYear: subA.indexByPeriod['2026-12'],
        componentIndexLink: subA.indexByPeriod['2026-12'],
        componentIndexCurr: subA.indexByPeriod['2027-12'],
        parentIndexPrevYear: groupRes.indexByPeriod['2026-12'],
        parentIndexLink: groupRes.indexByPeriod['2026-12'],
      }) +
      computeRibeYoYContribution({
        prevYearWeightShare: 0.4,
        currYearWeightShare: 0.2,
        componentIndexPrevYear: subB.indexByPeriod['2026-12'],
        componentIndexLink: subB.indexByPeriod['2026-12'],
        componentIndexCurr: subB.indexByPeriod['2027-12'],
        parentIndexPrevYear: groupRes.indexByPeriod['2026-12'],
        parentIndexLink: groupRes.indexByPeriod['2026-12'],
      }) +
      computeRibeYoYContribution({
        prevYearWeightShare: 0,
        currYearWeightShare: 0.35,
        componentIndexPrevYear: 100,
        componentIndexLink: subC.indexByPeriod['2026-12'],
        componentIndexCurr: subC.indexByPeriod['2027-12'],
        parentIndexPrevYear: groupRes.indexByPeriod['2026-12'],
        parentIndexLink: groupRes.indexByPeriod['2026-12'],
      });
    expect(ribe202712Sum).toBeCloseTo(exactYoY202712, 10);

    // Multi-year chained YoY (2028-02 vs 2027-02, where BOTH 2027 and 2028 are chain-linked)
    const exactYoY202802 =
      ((groupRes.indexByPeriod['2028-02'] / groupRes.indexByPeriod['2027-02']) - 1) * 100;
    const ribe202802Sum =
      computeRibeYoYContribution({
        prevYearWeightShare: 0.45,
        currYearWeightShare: 0.45,
        componentIndexPrevYear: subA.indexByPeriod['2027-02'],
        componentIndexLink: subA.indexByPeriod['2027-12'],
        componentIndexCurr: subA.indexByPeriod['2028-02'],
        parentIndexPrevYear: groupRes.indexByPeriod['2027-02'],
        parentIndexLink: groupRes.indexByPeriod['2027-12'],
        componentIndexPrevLink: subA.indexByPeriod['2026-12'],
        parentIndexPrevLink: groupRes.indexByPeriod['2026-12'],
      }) +
      computeRibeYoYContribution({
        prevYearWeightShare: 0.2,
        currYearWeightShare: 0.2,
        componentIndexPrevYear: subB.indexByPeriod['2027-02'],
        componentIndexLink: subB.indexByPeriod['2027-12'],
        componentIndexCurr: subB.indexByPeriod['2028-02'],
        parentIndexPrevYear: groupRes.indexByPeriod['2027-02'],
        parentIndexLink: groupRes.indexByPeriod['2027-12'],
        componentIndexPrevLink: subB.indexByPeriod['2026-12'],
        parentIndexPrevLink: groupRes.indexByPeriod['2026-12'],
      }) +
      computeRibeYoYContribution({
        prevYearWeightShare: 0.35,
        currYearWeightShare: 0.35,
        componentIndexPrevYear: subC.indexByPeriod['2027-02'],
        componentIndexLink: subC.indexByPeriod['2027-12'],
        componentIndexCurr: subC.indexByPeriod['2028-02'],
        parentIndexPrevYear: groupRes.indexByPeriod['2027-02'],
        parentIndexLink: groupRes.indexByPeriod['2027-12'],
        componentIndexPrevLink: subC.indexByPeriod['2026-12'],
        parentIndexPrevLink: groupRes.indexByPeriod['2026-12'],
      });
    expect(ribe202802Sum).toBeCloseTo(exactYoY202802, 10);
  });

  it('reduces computeRibeYoYContribution identically to classic Laspeyres in fixed-weight years', () => {
    const fixedLaspeyres = ((0.6 * (145 - 110)) / 120) * 100;

    // Explicit unchained mode (2025-2026)
    expect(
      computeRibeYoYContribution({
        prevYearWeightShare: 0.6,
        currYearWeightShare: 0.6,
        componentIndexPrevYear: 110,
        componentIndexLink: 130,
        componentIndexCurr: 145,
        parentIndexPrevYear: 120,
        parentIndexLink: 130,
        isChainLinked: false,
      })
    ).toBeCloseTo(fixedLaspeyres, 10);

    // Chained mode when weights are unchanged and link ratio I_L / I_{g,L} === 1
    expect(
      computeRibeYoYContribution({
        prevYearWeightShare: 0.6,
        currYearWeightShare: 0.6,
        componentIndexPrevYear: 110,
        componentIndexLink: 130,
        componentIndexCurr: 145,
        parentIndexPrevYear: 120,
        parentIndexLink: 130,
        isChainLinked: true,
      })
    ).toBeCloseTo(fixedLaspeyres, 10);
  });
});

describe('Issue #19 · Fix 3: Apparel (giyim) Subgroups Base Period Consistency (post-2025-01 vs 2025-01=100)', () => {
  describe.each<WeightProfileId>(['student_budget', 'tuik_2026'])('profile=%s', (profile) => {
    const report = computeIndexReport(profile);
    const giyim = report.groups.find((g) => g.id === 'giyim')!;

    it('reports post-2025-01 basePeriod matching series start and cumulativeChange === null for all giyim subgroups while preserving latestYoY and contributions', () => {
      expect(giyim.subgroups.length).toBeGreaterThanOrEqual(5);

      let contribSum = 0;
      for (const sg of giyim.subgroups) {
        expect(sg.basePeriod).toBe(sg.series[0].period);
        expect(sg.basePeriod > DISPLAY_START_PERIOD).toBe(true);
        expect(sg.series[0].index).toBe(100);
        expect(sg.cumulativeChange).toBeNull();
        expect(sg.latestIndex).toBeGreaterThan(0);
        expect(sg.latestYoY).not.toBeNull();
        expect(Number.isFinite(sg.latestYoY as number)).toBe(true);
        expect(sg.headlineYoYContrib).not.toBeNull();
        contribSum += sg.headlineYoYContrib ?? 0;
      }

      const groupContrib = report.latestHeadline.groupYoYContrib.giyim ?? 0;
      expect(Math.abs(contribSum - groupContrib)).toBeLessThanOrEqual(0.05);
    });

    it('keeps non-giyim core subgroups on 2025-01=100, anchors newly chained subgroups at (Y-1)-12=100, and preserves additive headlineYoYContrib', () => {
      for (const g of report.groups) {
        if (g.id === 'giyim') continue;
        const coreItemIds = new Set(
          g.items.filter((it) => it.inIndex && it.intraGroupWeight > 0).map((it) => it.id)
        );
        let subContribSum = 0;
        for (const sg of g.subgroups) {
          const spec = SUBGROUP_SPECS.find((s) => s.id === sg.id);
          const hasCoreItems = Boolean(spec?.itemIds.some((id) => coreItemIds.has(id)));
          if (hasCoreItems) {
            expect(sg.basePeriod).toBe(DISPLAY_START_PERIOD);
            expect(sg.cumulativeChange).toBe(Number((sg.latestIndex - 100).toFixed(2)));
          } else {
            expect(sg.basePeriod).toMatch(/^\d{4}-12$/);
            expect(sg.basePeriod > DISPLAY_START_PERIOD).toBe(true);
            expect(sg.series[0].period).toBe(sg.basePeriod);
            expect(sg.series[0].index).toBe(100);
            expect(sg.cumulativeChange).toBeNull();
          }
          expect(sg.headlineYoYContrib).not.toBeNull();
          subContribSum += sg.headlineYoYContrib ?? 0;
        }
        const groupContrib = report.latestHeadline.groupYoYContrib[g.id] ?? 0;
        expect(Math.abs(subContribSum - groupContrib)).toBeLessThanOrEqual(0.05);
      }
    });
  });
});

describe('Issue #51 · 2027-01+ Period Rollover & Chain-Link Consistency (in-memory fixtures)', () => {
  function buildRolloverWebTufeFixture(options: {
    extraMonths: string[];
    drop202512InApparel: boolean;
  }) {
    const wt = structuredClone(webtufeJson) as {
      metadata: Record<string, unknown>;
      webtufe_monthly: Array<Record<string, unknown>>;
      webtufe_apparel_subgroups_monthly_latest?: Array<{
        name: string;
        weight: number;
        mom: number;
        yoy: number;
        yoy_contrib: number;
        monthly: Array<{ period: string; mom: number }>;
      }>;
      webtufe_apparel_subgroups_monthly_dec_2026?: Array<{
        name: string;
        weight: number;
        mom: number;
        yoy: number;
        yoy_contrib: number;
        monthly: Array<{ period: string; mom: number }>;
      }>;
    };

    const existingPeriods = new Set(wt.webtufe_monthly.map((row) => String(row.period)));
    for (const period of options.extraMonths) {
      if (existingPeriods.has(period)) continue;
      wt.webtufe_monthly.push({
        period,
        tuik_mom: null,
        wt_mom: 3.1,
        tuik_yoy: null,
        wt_yoy: 28.5,
        food_tuik_mom: null,
        food_tuik_yoy: null,
        food_wt_mom: 4.2,
        food_wt_yoy: 30.5,
        apparel_wt_mom: 1.5,
        apparel_wt_yoy: 16.6,
        apparel_tuik_yoy: null,
        comms_wt_mom: 2.0,
        comms_wt_yoy: 32.0,
        comms_tuik_yoy: null,
        alctob_wt_mom: 3.0,
        alctob_wt_yoy: 29.2,
        alctob_tuik_yoy: null,
        prelim: true,
      });
    }

    const latestPeriod = options.extraMonths[options.extraMonths.length - 1] ?? '2027-01';
    wt.metadata.as_of_period = latestPeriod;
    wt.metadata.latest_webtufe_period = latestPeriod;
    wt.metadata.latest_subgroups_period = latestPeriod;
    wt.metadata.fetched_at = `${latestPeriod}-01`;

    for (const key of [
      'webtufe_apparel_subgroups_monthly_latest',
      'webtufe_apparel_subgroups_monthly_dec_2026',
    ] as const) {
      const list = wt[key];
      if (!Array.isArray(list)) continue;
      wt[key] = list.map((sg) => {
        const filtered = options.drop202512InApparel
          ? sg.monthly.filter((m) => m.period !== '2025-12')
          : [...sg.monthly];
        const existingSubPeriods = new Set(filtered.map((m) => m.period));
        for (const period of options.extraMonths) {
          if (!existingSubPeriods.has(period)) {
            filtered.push({ period, mom: 1.5 });
          }
        }
        return {
          ...sg,
          mom: 1.5,
          monthly: filtered,
        };
      });
    }

    return wt;
  }

  function buildRolloverPricesFixture(extraDates: string[]) {
    const prices = structuredClone(pricesJson) as {
      metadata: Record<string, unknown>;
      categories: Record<
        string,
        {
          items?: Array<{
            id: string;
            observations: Array<{ date: string; price: number; confidence: string }>;
          }>;
        }
      >;
    };

    const latestDate = extraDates[extraDates.length - 1] ?? '2027-01-01';
    prices.metadata.generated_at = latestDate;

    for (const cat of Object.values(prices.categories)) {
      for (const item of cat.items ?? []) {
        if (
          !item.id.startsWith('ofisgross_') &&
          !item.id.startsWith('sok_') &&
          !item.id.startsWith('endeksa_')
        ) {
          continue;
        }
        for (let i = 0; i < extraDates.length; i++) {
          const date = extraDates[i];
          const last = item.observations[item.observations.length - 1];
          if (!last || last.date >= date) continue;
          item.observations.push({
            date,
            price: Number((last.price * (1.04 + i * 0.01)).toFixed(2)),
            confidence: last.confidence,
          });
        }
      }
    }

    return prices;
  }

  describe.each<WeightProfileId>(['student_budget', 'tuik_2026'])('profile=%s', (profile) => {
    it('preserves exact chained subgroup reconstruction, basePeriod semantics, and Ribe YoY additivity on 2027-01 rollover (merged apparel history + newly activated egitim_kirtasiye)', () => {
      const report = computeIndexReport(profile, {
        webtufeDataset: buildRolloverWebTufeFixture({
          extraMonths: ['2027-01'],
          drop202512InApparel: false,
        }),
        pricesDataset: buildRolloverPricesFixture(['2027-01-01']),
      });

      expect(report.latestPeriod).toBe('2027-01');
      expect(report.chainLinkYears).toEqual([2027]);

      // Headline YoY additivity across all 9 groups
      const headlineYoY = report.latestHeadline.yoy!;
      const groupContribSum = Object.values(report.latestHeadline.groupYoYContrib).reduce<number>(
        (acc, v) => acc + (v ?? 0),
        0
      );
      expect(Math.abs(groupContribSum - headlineYoY)).toBeLessThanOrEqual(0.05);

      // Chained vs pure fixed-base groups
      const groupById = new Map(report.groups.map((g) => [g.id, g]));
      for (const chainedId of ['gida', 'barinma', 'yemekhane_kafe', 'egitim_kampus'] as GroupId[]) {
        expect(groupById.get(chainedId)!.chainLinkYears).toContain(2027);
      }
      for (const fixedId of ['ulastirma', 'spor_kultur', 'bilgi_iletisim', 'alkol_tutun'] as GroupId[]) {
        expect(groupById.get(fixedId)!.chainLinkYears).toEqual([]);
      }

      // Apparel preserves 2025-12 basePeriod when sync merges history AND computes historical 2026-12 YoY
      const giyim = groupById.get('giyim')!;
      for (const sg of giyim.subgroups) {
        expect(sg.basePeriod).toBe('2025-12');
        expect(sg.cumulativeChange).toBeNull();
        expect(sg.series[0].period).toBe('2025-12');
        expect(sg.series[0].index).toBe(100);
        const dec2026Pt = sg.series.find((pt) => pt.period === '2026-12');
        expect(dec2026Pt?.yoy).not.toBeNull();
      }

      // Newly activated 2027 stationery subgroup anchors cleanly at 2026-12=100 with cumulativeChange=null
      const egitim = groupById.get('egitim_kampus')!;
      const kirtasiye = egitim.subgroups.find((sg) => sg.id === 'egitim_kirtasiye');
      expect(kirtasiye).toBeDefined();
      expect(kirtasiye!.basePeriod).toBe('2026-12');
      expect(kirtasiye!.cumulativeChange).toBeNull();
      expect(kirtasiye!.series[0]).toMatchObject({ period: '2026-12', index: 100 });
      expect(kirtasiye!.latestIndex).toBeGreaterThan(100);

      // Every non-giyim group reconstructs identically via reconstructGroupIndexFromSubgroups
      // and satisfies additive subgroup YoY contribution invariant
      for (const g of report.groups) {
        const parentContrib = report.latestHeadline.groupYoYContrib[g.id] ?? 0;
        const subContribSum = g.subgroups.reduce((acc, sg) => acc + (sg.headlineYoYContrib ?? 0), 0);
        expect(Math.abs(subContribSum - parentContrib)).toBeLessThanOrEqual(0.05);

        if (g.id === 'giyim') continue;
        const isChained = g.chainLinkYears.includes(2027);
        const reconstructed = reconstructGroupIndexFromSubgroups(
          g.subgroups.map((sg) => ({
            id: sg.id,
            weight: sg.intraGroupWeight,
            indexAtPeriod: sg.latestIndex,
            indexAtLink: isChained
              ? sg.series.find((pt) => pt.period === '2026-12')?.index
              : undefined,
          })),
          isChained ? g.monthlyIndex['2026-12'] : undefined
        );
        expect(Math.abs(reconstructed - g.latestIndex)).toBeLessThanOrEqual(0.05);
      }

      // Monthly bulletins and historical slicing remain clean across the 2026->2027 boundary
      const jan2027 = buildMonthlyReport(report, '2027-01');
      expect(jan2027).not.toBeNull();
      expect(jan2027!.mom).not.toBeNull();
      const janMoMContribSum = jan2027!.groups.reduce((acc, g) => acc + (g.momContrib ?? 0), 0);
      expect(Math.abs(janMoMContribSum - (jan2027!.mom as number))).toBeLessThanOrEqual(0.05);

      const slicedDec2026 = sliceIndexReportAtPeriod(report, '2026-12');
      expect(slicedDec2026.latestPeriod).toBe('2026-12');
      expect(slicedDec2026.chainLinkYears).toEqual([]);
      for (const g of slicedDec2026.groups) {
        expect(g.chainLinkYears).toEqual([]);
      }
    });

    it('handles rolling-window apparel monthly payloads starting at 2026-01 cleanly without breaking basePeriod invariants', () => {
      const report = computeIndexReport(profile, {
        webtufeDataset: buildRolloverWebTufeFixture({
          extraMonths: ['2027-01'],
          drop202512InApparel: true,
        }),
        pricesDataset: buildRolloverPricesFixture(['2027-01-01']),
      });

      const giyim = report.groups.find((g) => g.id === 'giyim')!;
      let contribSum = 0;
      for (const sg of giyim.subgroups) {
        expect(sg.basePeriod).toBe('2026-01');
        expect(sg.series[0].period).toBe('2026-01');
        expect(sg.series[0].index).toBe(100);
        expect(sg.cumulativeChange).toBeNull();
        expect(sg.headlineYoYContrib).not.toBeNull();
        contribSum += sg.headlineYoYContrib ?? 0;
      }
      const groupContrib = report.latestHeadline.groupYoYContrib.giyim ?? 0;
      expect(Math.abs(contribSum - groupContrib)).toBeLessThanOrEqual(0.05);
    });

    it('maintains exact chained reconstruction and additivity across multi-year rollover into 2028-01', () => {
      const extraMonths = [
        '2027-01', '2027-02', '2027-03', '2027-04', '2027-05', '2027-06',
        '2027-07', '2027-08', '2027-09', '2027-10', '2027-11', '2027-12',
        '2028-01',
      ];
      const report = computeIndexReport(profile, {
        webtufeDataset: buildRolloverWebTufeFixture({
          extraMonths,
          drop202512InApparel: false,
        }),
        pricesDataset: buildRolloverPricesFixture(['2027-01-01', '2027-12-15', '2028-01-01']),
      });

      expect(report.latestPeriod).toBe('2028-01');
      expect(report.chainLinkYears).toEqual([2027, 2028]);

      const latestYear = 2028;
      const linkPeriod = '2027-12';
      for (const g of report.groups) {
        const parentContrib = report.latestHeadline.groupYoYContrib[g.id] ?? 0;
        const subContribSum = g.subgroups.reduce((acc, sg) => acc + (sg.headlineYoYContrib ?? 0), 0);
        expect(Math.abs(subContribSum - parentContrib)).toBeLessThanOrEqual(0.05);

        if (g.id === 'giyim') continue;
        const isChained = g.chainLinkYears.includes(latestYear);
        const reconstructed = reconstructGroupIndexFromSubgroups(
          g.subgroups.map((sg) => ({
            id: sg.id,
            weight: sg.intraGroupWeight,
            indexAtPeriod: sg.latestIndex,
            indexAtLink: isChained
              ? sg.series.find((pt) => pt.period === linkPeriod)?.index
              : undefined,
          })),
          isChained ? g.monthlyIndex[linkPeriod] : undefined
        );
        expect(Math.abs(reconstructed - g.latestIndex)).toBeLessThanOrEqual(0.05);
      }
    });
  });
});
