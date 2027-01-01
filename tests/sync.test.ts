import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';

import pricesJson from '../data/prices.json';
import surveyWeightsJson from '../data/survey/weights.json';
import webtufeJson from '../data/webtufe_and_weights.json';
import {
  CONFIDENCE_LEVELS,
  getLatestWebTufeAlctobSubgroupsMonthly,
  getLatestWebTufeApparelSubgroupsMonthly,
  getLatestWebTufeCommsSubgroupsMonthly,
  getLatestWebTufeFoodSubgroups,
  getLatestWebTufeSubgroupsSummary,
  GROUP_IDS,
  isConfidenceLevel,
  isFiniteNumber,
  isGroupId,
  isPlainRecord,
  isPricesDataset,
  isRawPriceCategory,
  isRawPriceItem,
  isRawPriceObservation,
  isSurveyUncertaintyEntry,
  isSurveyWeightsDataset,
  isValidIsoDate,
  isValidPeriod,
  isWebTufeDataset,
  isWebTufeExcludedGroup,
  isWebTufeMonthlyPoint,
  isWebTufeMonthlyRow,
  isWebTufeMonthlySubgroup,
  isWebTufeSubgroup,
  parsePricesDataset,
  parseSurveyWeightsDataset,
  parseWebTufeDataset,
} from '../src/data/schemas';

import {
  detectTariffAlerts,
  diffAtletikTariffTables,
  formatPricesJson,
  loadQuarantineStore,
  syncSnapshotsToPrices,
  syncSnapshotsToWebTufe,
  writeJsonAtomic,
  writeTextAtomic,
} from '../scripts/sync_snapshots_to_prices.mjs';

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

function makeBasePricesDoc(
  observations: Array<Record<string, unknown>> = [
    { date: '2026-12-01', price: 100, confidence: 'verified' },
  ],
  extraCategories: Record<string, unknown> = {}
) {
  return {
    metadata: {
      project: 'hacettepe-price-index',
      generated_at: '2026-12-01',
      currency: 'TRY',
      coverage: '2022-09 to 2026-12',
    },
    categories: {
      kampus_yeme_icme: {
        label: 'Kampüs Yeme-İçme',
        items: [
          {
            id: 'parlar_cati_acik_bufe_yemek',
            name: 'Çatı Açık Büfe Yemek (100g)',
            observations,
          },
        ],
      },
      ...extraCategories,
    },
  };
}

describe('syncSnapshotsToPrices — uncovered anomaly, conflict, checkpoint & audit branches', () => {
  it('quarantines downward single-step price drops (ratio < 0.4x) on new dates and on same-date automated updates', () => {
    // 1) New date drop: 100 -> 30 (0.30x < 0.4x, still inside [15, 500] bounds)
    const pricesNew = makeBasePricesDoc([{ date: '2026-12-01', price: 100, confidence: 'verified' }]);
    const snapDrop = {
      runs: [
        {
          date: '2026-12-10',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 30 } } },
        },
      ],
    };

    const resNew = syncSnapshotsToPrices(snapDrop, pricesNew);
    expect(resNew.changed).toBe(false);
    expect(resNew.report.anomalies_quarantined).toBe(1);
    expect(resNew.report.anomalies[0]).toMatchObject({
      date: '2026-12-10',
      itemId: 'parlar_cati_acik_bufe_yemek',
      prevPrice: 100,
      nextPrice: 30,
      ratio: 0.3,
      kind: 'single_step_ratio',
    });
    expect(resNew.updatedPrices.categories.kampus_yeme_icme.items[0].observations).toHaveLength(1);

    // 2) Same-date automated observation update also checks single-step ratio against prevObs
    const pricesSameDate = makeBasePricesDoc([
      { date: '2026-12-01', price: 100, confidence: 'verified' },
      {
        date: '2026-12-10',
        price: 105,
        confidence: 'verified',
        note: 'Otomatik anlık görüntü (Çatı Açık Büfe)',
      },
    ]);
    const resSameDate = syncSnapshotsToPrices(snapDrop, pricesSameDate);
    expect(resSameDate.changed).toBe(false);
    expect(resSameDate.report.updated).toHaveLength(0);
    expect(resSameDate.report.anomalies_quarantined).toBe(1);
    expect(resSameDate.report.anomalies[0]).toMatchObject({
      kind: 'single_step_ratio',
      prevPrice: 100,
      nextPrice: 30,
    });
    expect(resSameDate.updatedPrices.categories.kampus_yeme_icme.items[0].observations[1].price).toBe(105);
  });

  it('quarantines both minPrice and maxPrice out_of_bounds anomalies (with and without prior observations)', () => {
    // parlar_cati_acik_bufe_yemek has bounds [15, 500]
    const pricesWithPrev = makeBasePricesDoc([{ date: '2026-12-01', price: 30, confidence: 'verified' }]);
    const belowMinSnap = {
      runs: [
        {
          date: '2026-12-10',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 10 } } },
        },
      ],
    };

    const resBelow = syncSnapshotsToPrices(belowMinSnap, pricesWithPrev);
    expect(resBelow.changed).toBe(false);
    expect(resBelow.report.anomalies_quarantined).toBe(1);
    expect(resBelow.report.anomalies[0]).toMatchObject({
      kind: 'out_of_bounds',
      prevPrice: 30,
      nextPrice: 10,
      reason: 'Out of configured bounds [15, 500]',
    });

    // Above maxPrice with empty observation history -> prevPrice & ratio are null
    const pricesEmpty = makeBasePricesDoc([]);
    const aboveMaxSnap = {
      runs: [
        {
          date: '2026-12-10',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 750 } } },
        },
      ],
    };
    const resAbove = syncSnapshotsToPrices(aboveMaxSnap, pricesEmpty);
    expect(resAbove.changed).toBe(false);
    expect(resAbove.report.anomalies[0]).toMatchObject({
      kind: 'out_of_bounds',
      prevPrice: null,
      nextPrice: 750,
      ratio: null,
    });
  });

  it('bypasses both single_step_ratio and out_of_bounds checks when allowAnomalies is true (--allow-anomalies)', () => {
    const pricesDoc = makeBasePricesDoc([{ date: '2026-12-01', price: 100, confidence: 'verified' }]);
    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-10',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 25 } } }, // 0.25x drop
        },
        {
          date: '2026-12-15',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 650 } } }, // > maxPrice 500
        },
      ],
    };

    const res = syncSnapshotsToPrices(snapshotsDoc, pricesDoc, { allowAnomalies: true });
    expect(res.changed).toBe(true);
    expect(res.report.anomalies).toHaveLength(0);
    expect(res.report.anomalies_quarantined).toBe(0);
    expect(res.report.inserted).toHaveLength(2);
    expect(
      res.updatedPrices.categories.kampus_yeme_icme.items[0].observations.map((o: { price: number }) => o.price)
    ).toEqual([100, 25, 650]);
  });

  it('never overwrites a same-date manual observation (manual_conflicts), while updating automated observations cleanly', () => {
    // 1) Manual observation (no AUTOMATED_NOTE_PREFIX)
    const manualPrices = makeBasePricesDoc([
      {
        date: '2026-12-10',
        price: 70,
        confidence: 'verified',
        note: 'Manuel saha doğrulaması — kampüs panosu',
      },
    ]);
    const snapshot = {
      runs: [
        {
          date: '2026-12-10',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 75 } } },
        },
      ],
    };

    const manualRes = syncSnapshotsToPrices(snapshot, manualPrices);
    expect(manualRes.changed).toBe(false);
    expect(manualRes.report.updated).toHaveLength(0);
    expect(manualRes.report.manual_conflicts).toEqual([
      {
        date: '2026-12-10',
        itemId: 'parlar_cati_acik_bufe_yemek',
        existingPrice: 70,
        snapshotPrice: 75,
      },
    ]);
    expect(manualRes.updatedPrices.categories.kampus_yeme_icme.items[0].observations[0].price).toBe(70);

    // 2) Same-date automated observation (starts with 'Otomatik anlık görüntü') IS updated
    const autoPrices = makeBasePricesDoc([
      { date: '2026-12-01', price: 65, confidence: 'verified' },
      {
        date: '2026-12-10',
        price: 70,
        confidence: 'verified',
        note: 'Otomatik anlık görüntü (Çatı Açık Büfe)',
      },
    ]);
    const autoRes = syncSnapshotsToPrices(snapshot, autoPrices);
    expect(autoRes.changed).toBe(true);
    expect(autoRes.report.manual_conflicts).toHaveLength(0);
    expect(autoRes.report.updated).toEqual([
      {
        date: '2026-12-10',
        itemId: 'parlar_cati_acik_bufe_yemek',
        oldPrice: 70,
        newPrice: 75,
      },
    ]);
    expect(autoRes.updatedPrices.categories.kampus_yeme_icme.items[0].observations[1].price).toBe(75);
  });

  it('handles monthlyCheckpoints: true (skip same-month unchanged, insert new-month checkpoint) vs false (skip all unchanged)', () => {
    const pricesDoc = makeBasePricesDoc([{ date: '2026-12-05', price: 70, confidence: 'verified' }]);
    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-20',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 70 } } }, // same month, unchanged
        },
        {
          date: '2027-01-05',
          sources: { cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 70 } } }, // new month, unchanged
        },
      ],
    };

    const withCheckpoints = syncSnapshotsToPrices(snapshotsDoc, pricesDoc, {
      monthlyCheckpoints: true,
    });
    expect(withCheckpoints.changed).toBe(true);
    expect(withCheckpoints.report.skipped_unchanged_same_month).toBe(1);
    expect(withCheckpoints.report.skipped_changes_only).toBe(0);
    expect(withCheckpoints.report.inserted).toEqual([
      {
        date: '2027-01-05',
        itemId: 'parlar_cati_acik_bufe_yemek',
        prevPrice: 70,
        price: 70,
        kind: 'monthly_checkpoint',
      },
    ]);
    expect(withCheckpoints.updatedPrices.metadata.coverage).toBe('2022-09 to 2027-01');

    const changesOnly = syncSnapshotsToPrices(snapshotsDoc, pricesDoc, {
      monthlyCheckpoints: false,
    });
    expect(changesOnly.changed).toBe(false);
    expect(changesOnly.report.inserted).toHaveLength(0);
    expect(changesOnly.report.skipped_changes_only).toBe(2);
    expect(changesOnly.report.skipped_unchanged_same_month).toBe(0);
  });

  it('audits osym_registry_audit for price mismatches, missing dates, missing items, and clean matches', () => {
    const pricesDoc = makeBasePricesDoc(undefined, {
      osym_sinav_ucretleri: {
        label: 'ÖSYM Sınav Ücretleri',
        items: [
          {
            id: 'osym_yks_oturum',
            name: 'YKS Oturum',
            observations: [
              { date: '2025-02-01', price: 450, confidence: 'verified' },
              { date: '2026-02-01', price: 650, confidence: 'verified' }, // wrong vs registry 700
            ],
          },
          {
            id: 'osym_ales',
            name: 'ALES',
            observations: [{ date: '2025-03-01', price: 750, confidence: 'verified' }],
          },
        ],
      },
    });

    const snapshotsWithMismatches = {
      runs: [
        {
          date: '2026-12-20',
          sources: {
            osym_fees: {
              status: 'ok',
              data: {
                verified_fee_registry: [
                  {
                    item_id: 'osym_yks_oturum',
                    schedule: [
                      { date: '2025-02-01', price: 450 }, // match
                      { date: '2026-02-01', price: 700 }, // mismatch (650 vs 700)
                    ],
                  },
                  {
                    item_id: 'osym_ales',
                    schedule: [
                      { date: '2025-03-01', price: 750 }, // match
                      { date: '2026-03-01', price: 900 }, // missing date point -> null
                    ],
                  },
                  {
                    item_id: 'osym_yds_missing',
                    schedule: [{ date: '2026-01-01', price: 850 }], // missing item
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const res = syncSnapshotsToPrices(snapshotsWithMismatches, pricesDoc);
    expect(res.report.osym_registry_audit).toEqual({
      checked: true,
      source_run_date: '2026-12-20',
      points_checked: 4,
      mismatch_count: 3,
      mismatches: [
        { itemId: 'osym_yks_oturum', date: '2026-02-01', registryPrice: 700, pricesJsonPrice: 650 },
        { itemId: 'osym_ales', date: '2026-03-01', registryPrice: 900, pricesJsonPrice: null },
        { itemId: 'osym_yds_missing', reason: 'missing item in prices.json' },
      ],
    });

    // Clean match case
    const cleanSnap = {
      runs: [
        {
          date: '2026-12-21',
          sources: {
            osym_fees: {
              status: 'ok',
              data: {
                verified_fee_registry: [
                  { item_id: 'osym_ales', schedule: [{ date: '2025-03-01', price: 750 }] },
                ],
              },
            },
          },
        },
      ],
    };
    const cleanRes = syncSnapshotsToPrices(cleanSnap, pricesDoc);
    expect(cleanRes.report.osym_registry_audit).toMatchObject({
      checked: true,
      points_checked: 1,
      mismatch_count: 0,
      mismatches: [],
    });
  });

  it('throws on invalid snapshotsDoc or pricesDoc inputs', () => {
    expect(() => syncSnapshotsToPrices({} as never, makeBasePricesDoc())).toThrow(/Invalid snapshots/);
    expect(() => syncSnapshotsToPrices({ runs: [] }, {} as never)).toThrow(/Invalid prices/);
  });
});

describe('diffAtletikTariffTables & detectTariffAlerts (atletik_tariff_changed)', () => {
  it('reports added/removed tables, changed headers, changed prices (including null/X), and added/removed rows', () => {
    const prevTables = [
      {
        key: 'ogrenci_bireysel',
        headers: ['1 Ay', '3 Ay'],
        rows: [
          { label: 'Tam Paket', prices: [1200, 3000] },
          { label: 'Eski Paket', prices: [900, null] },
        ],
      },
      {
        key: 'mezun_bireysel',
        headers: ['1 Ay'],
        rows: [{ label: 'Tam Paket', prices: [2500] }],
      },
    ];

    const currTables = [
      {
        key: 'ogrenci_bireysel',
        headers: ['1 Ay', '6 Ay'],
        rows: [
          { label: 'Tam Paket', prices: [1450, null] },
          { label: 'Yeni Havuz Paketi', prices: [800, 4000] },
        ],
      },
      {
        key: 'gunubirlik',
        headers: ['Havuz'],
        rows: [{ label: 'Tek Giriş', prices: [200] }],
      },
    ];

    const diff = diffAtletikTariffTables(prevTables, currTables);
    expect(diff).toContain('ogrenci_bireysel: sütun 2 başlığı 3 Ay -> 6 Ay');
    expect(diff).toContain('ogrenci_bireysel · Tam Paket · 1 Ay: 1200 -> 1450');
    expect(diff).toContain('ogrenci_bireysel · Tam Paket · 6 Ay: 3000 -> X');
    expect(diff).toContain('ogrenci_bireysel · Yeni Havuz Paketi: yeni satır');
    expect(diff).toContain('ogrenci_bireysel · Eski Paket: satır kaldırıldı');
    expect(diff).toContain('gunubirlik: yeni ücret tablosu eklendi');
    expect(diff).toContain('mezun_bireysel: ücret tablosu kaldırıldı');

    // Identical content fallback message & non-array guard
    expect(diffAtletikTariffTables(prevTables, prevTables)).toEqual(['tablo yapısı değişti']);
    expect(diffAtletikTariffTables(null as never, currTables)).toEqual([]);
  });

  it('emits atletik_tariff_changed alert when two consecutive ok hacettepe_sksdb runs have differing tariff_tables', () => {
    const prevTables = [
      {
        key: 'ogrenci_bireysel',
        headers: ['1 Ay'],
        rows: [{ label: 'Tam Paket', prices: [1200] }],
      },
    ];
    const currTables = [
      {
        key: 'ogrenci_bireysel',
        headers: ['1 Ay'],
        rows: [{ label: 'Tam Paket', prices: [1500] }],
      },
    ];

    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-20',
          sources: {
            hacettepe_sksdb: {
              status: 'ok',
              data: {
                pages: {
                  atletik_ucretleri: {
                    url: 'https://atletik.hacettepe.edu.tr/uyelik-tipi/uyelik-ucretleri',
                    tariff_tables: prevTables,
                  },
                },
              },
            },
          },
        },
        {
          date: '2026-12-21',
          sources: {
            hacettepe_sksdb: {
              status: 'ok',
              data: {
                pages: {
                  atletik_ucretleri: {
                    url: 'https://atletik.hacettepe.edu.tr/uyelik-tipi/uyelik-ucretleri',
                    tariff_tables: currTables,
                  },
                },
              },
            },
          },
        },
      ],
    };

    const alerts = detectTariffAlerts(snapshotsDoc);
    expect(alerts).toHaveLength(1);
    expect(alerts[0]).toMatchObject({
      type: 'atletik_tariff_changed',
      date: '2026-12-21',
      page: 'atletik_ucretleri',
      label: 'HacettepeAtletik Üyelik Ücretleri',
      changes: ['ogrenci_bireysel · Tam Paket · 1 Ay: 1200 -> 1500'],
    });

    // No alert when tables are identical
    const identicalDoc = {
      runs: [
        snapshotsDoc.runs[0],
        {
          ...snapshotsDoc.runs[1],
          sources: {
            hacettepe_sksdb: {
              status: 'ok',
              data: {
                pages: {
                  atletik_ucretleri: { tariff_tables: prevTables },
                },
              },
            },
          },
        },
      ],
    };
    expect(detectTariffAlerts(identicalDoc)).toEqual([]);
  });
});

describe('syncSnapshotsToWebTufe — food, apparel & alctob subgroup monthly series', () => {
  const makeMonthlySubgroups = (prefix: string, count: number) =>
    Array.from({ length: count }, (_, idx) => ({
      name: `${prefix} ${idx + 1}`,
      weight: Number((1.2 + idx * 0.5).toFixed(2)),
      mom: 1.5,
      yoy: 28.4,
      yoy_contrib: 0.3,
      monthly: [
        { period: '2026-12', mom: 1.1 },
        { period: '2026-11', mom: 0.9 },
      ],
    }));

  it('updates food, apparel, and alctob subgroup series (latest + legacy keys), filters invalid rows, and stays idempotent', () => {
    const baseWebTufe = {
      metadata: { fetched_at: '2026-11-30', latest_webtufe_period: '2026-11' },
      webtufe_monthly: [
        { period: '2026-11', wt_mom: 1.4, wt_yoy: 31.0, tuik_mom: 1.2, tuik_yoy: 30.5 },
      ],
    };

    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-26',
          sources: {
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                monthly_series: [
                  { period: '2026-12', wt_mom: 1.6, wt_yoy: 30.2, tuik_mom: null, tuik_yoy: null, prelim: true },
                ],
                food_subgroups: Array.from({ length: 10 }, (_, idx) => ({
                  name: `Gıda ${idx + 1}`,
                  weight: 2.0,
                  mom: 1.8,
                  yoy: 32.0,
                  yoy_contrib: 0.4,
                })),
                subgroup_monthly_series: {
                  apparel: [
                    ...makeMonthlySubgroups('Giyim', 5),
                    // Duplicate name -> dropped
                    { name: 'Giyim 1', weight: 9.9, mom: 1.0, yoy: 20.0, monthly: [{ period: '2026-11', mom: 1 }, { period: '2026-12', mom: 1 }] },
                    // Only 1 monthly point -> dropped
                    { name: 'Tek Ay', weight: 2.0, mom: 1.0, yoy: 20.0, monthly: [{ period: '2026-12', mom: 1 }] },
                  ],
                  alctob: [
                    ...makeMonthlySubgroups('Alkol-Tütün', 4),
                    // Out-of-range mom -> dropped
                    { name: 'Outlier Alkol', weight: 1.5, mom: 99, yoy: 20.0, monthly: [{ period: '2026-11', mom: 1 }, { period: '2026-12', mom: 1 }] },
                  ],
                },
              },
            },
          },
        },
      ],
    };

    const synced = syncSnapshotsToWebTufe(snapshotsDoc, baseWebTufe);
    expect(synced.changed).toBe(true);
    expect(synced.report.food_subgroups_updated).toBe(true);
    expect(synced.report.apparel_subgroups_updated).toBe(true);
    expect(synced.report.alctob_subgroups_updated).toBe(true);

    // Food subgroups (both latest + legacy alias)
    expect(synced.updatedWebTufe.webtufe_food_subgroups_latest).toHaveLength(10);
    expect(synced.updatedWebTufe.webtufe_food_subgroups_dec_2026).toHaveLength(10);

    // Apparel sorted descending by weight, monthly points sorted ascending by period
    const apparelMonthly = synced.updatedWebTufe.webtufe_apparel_subgroups_monthly_latest;
    expect(apparelMonthly).toHaveLength(5);
    expect(apparelMonthly[0].name).toBe('Giyim 5');
    expect(apparelMonthly[0].monthly.map((m: { period: string }) => m.period)).toEqual(['2026-11', '2026-12']);
    expect(synced.updatedWebTufe.webtufe_apparel_subgroups_latest).toHaveLength(5);
    expect(synced.updatedWebTufe.webtufe_apparel_subgroups_latest[0].monthly).toBeUndefined();
    expect(synced.updatedWebTufe.webtufe_apparel_subgroups_monthly_dec_2026).toHaveLength(5);

    // Alctob sorted descending by weight & outlier dropped
    const alctobMonthly = synced.updatedWebTufe.webtufe_alctob_subgroups_monthly_latest;
    expect(alctobMonthly).toHaveLength(4);
    expect(alctobMonthly[0].name).toBe('Alkol-Tütün 4');
    expect(synced.updatedWebTufe.webtufe_alctob_subgroups_latest).toHaveLength(4);
    expect(synced.updatedWebTufe.webtufe_alctob_subgroups_monthly_dec_2026).toHaveLength(4);
    expect(synced.updatedWebTufe.metadata.schema_version).toBe(2);
    expect(synced.updatedWebTufe.metadata.as_of_period).toBe('2026-12');
    expect(synced.updatedWebTufe.metadata.latest_subgroups_period).toBe('2026-12');

    // Re-applying identical snapshot is idempotent
    const second = syncSnapshotsToWebTufe(snapshotsDoc, synced.updatedWebTufe);
    expect(second.changed).toBe(false);
    expect(second.report.food_subgroups_updated).toBe(false);
    expect(second.report.apparel_subgroups_updated).toBe(false);
    expect(second.report.alctob_subgroups_updated).toBe(false);
  });

  it('skips cleanly when no next_rsc_json run exists and ignores below-threshold subgroup counts', () => {
    const baseWebTufe = {
      metadata: { fetched_at: '2026-11-30' },
      webtufe_monthly: [{ period: '2026-11', wt_mom: 1.4, wt_yoy: 31.0, tuik_mom: 1.2, tuik_yoy: 30.5 }],
    };

    const noRsc = syncSnapshotsToWebTufe(
      { runs: [{ date: '2026-12-26', sources: { webtufe: { status: 'ok', data: { parser_mode: 'html_fallback' } } } }] },
      baseWebTufe
    );
    expect(noRsc.changed).toBe(false);
    expect(noRsc.report.skipped_reason).toMatch(/No structured Next\.js RSC/i);

    const tooFew = syncSnapshotsToWebTufe(
      {
        runs: [
          {
            date: '2026-12-26',
            sources: {
              webtufe: {
                status: 'ok',
                data: {
                  parser_mode: 'next_rsc_json',
                  monthly_series: [{ period: '2026-11', wt_mom: 1.4, wt_yoy: 31.0, tuik_mom: 1.2, tuik_yoy: 30.5 }],
                  subgroup_monthly_series: {
                    apparel: makeMonthlySubgroups('Giyim', 4), // < 5
                    alctob: makeMonthlySubgroups('Alkol', 3), // < 4
                  },
                },
              },
            },
          },
        ],
      },
      baseWebTufe
    );
    expect(tooFew.changed).toBe(false);
    expect(tooFew.report.apparel_subgroups_updated).toBe(false);
    expect(tooFew.report.alctob_subgroups_updated).toBe(false);
  });

  it('preserves contiguous historical subgroup months across rolling 13-month window rollovers (2026-12 -> 2027-01 -> 2027-02) without dropping 2025-12', () => {
    const periodsDec2026 = [
      '2025-12', '2026-01', '2026-02', '2026-03', '2026-04', '2026-05',
      '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12',
    ];
    const periodsJan2027 = [
      '2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06',
      '2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01',
    ];
    const periodsFeb2027 = [
      '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07',
      '2026-08', '2026-09', '2026-10', '2026-11', '2026-12', '2027-01', '2027-02',
    ];

    const makeSeries = (prefix: string, count: number, periods: string[], latestMom: number) =>
      Array.from({ length: count }, (_, idx) => ({
        name: `${prefix} ${idx + 1}`,
        weight: Number((1.0 + idx * 0.5).toFixed(2)),
        mom: latestMom,
        yoy: 20.0,
        yoy_contrib: 0.25,
        monthly: periods.map((period, pIdx) => ({
          period,
          mom: pIdx === periods.length - 1 ? latestMom : Number((0.5 + idx * 0.1).toFixed(2)),
        })),
      }));

    const existingWebTufe = {
      metadata: { fetched_at: '2026-12-26', latest_webtufe_period: '2026-12' },
      webtufe_monthly: [
        { period: '2026-12', wt_mom: 0.73, wt_yoy: 30.95, tuik_mom: null, tuik_yoy: null, prelim: true },
      ],
      webtufe_apparel_subgroups_monthly_latest: makeSeries('Giyim', 5, periodsDec2026, -2.5),
      webtufe_apparel_subgroups_latest: makeSeries('Giyim', 5, periodsDec2026, -2.5).map(
        ({ monthly: _m, ...rest }) => rest
      ),
    };

    const jan2027Snapshot = {
      runs: [
        {
          date: '2027-01-01',
          sources: {
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                monthly_series: [
                  { period: '2026-12', wt_mom: 0.75, wt_yoy: 31.0, tuik_mom: null, tuik_yoy: null, prelim: true },
                  { period: '2027-01', wt_mom: 3.1, wt_yoy: 28.5, tuik_mom: null, tuik_yoy: null, prelim: true },
                ],
                subgroup_monthly_series: {
                  apparel: makeSeries('Giyim', 5, periodsJan2027, 1.5),
                },
              },
            },
          },
        },
      ],
    };

    const syncedJan = syncSnapshotsToWebTufe(jan2027Snapshot, existingWebTufe);
    expect(syncedJan.changed).toBe(true);
    expect(syncedJan.report.apparel_subgroups_updated).toBe(true);
    const janMonthly = syncedJan.updatedWebTufe.webtufe_apparel_subgroups_monthly_latest[0].monthly;
    expect(janMonthly).toHaveLength(14);
    expect(janMonthly[0].period).toBe('2025-12');
    expect(janMonthly[janMonthly.length - 1]).toEqual({ period: '2027-01', mom: 1.5 });

    // Re-applying identical 2027-01 snapshot stays idempotent
    const syncedJanAgain = syncSnapshotsToWebTufe(jan2027Snapshot, syncedJan.updatedWebTufe);
    expect(syncedJanAgain.changed).toBe(false);
    expect(syncedJanAgain.report.apparel_subgroups_updated).toBe(false);

    // Next month's rolling window (2026-02..2027-02) still preserves both 2025-12 and 2026-01
    const feb2027Snapshot = {
      runs: [
        {
          date: '2027-02-01',
          sources: {
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                monthly_series: [
                  { period: '2027-02', wt_mom: 2.2, wt_yoy: 27.9, tuik_mom: null, tuik_yoy: null, prelim: true },
                ],
                subgroup_monthly_series: {
                  apparel: makeSeries('Giyim', 5, periodsFeb2027, -1.2),
                },
              },
            },
          },
        },
      ],
    };
    const syncedFeb = syncSnapshotsToWebTufe(feb2027Snapshot, syncedJan.updatedWebTufe);
    const febMonthly = syncedFeb.updatedWebTufe.webtufe_apparel_subgroups_monthly_latest[0].monthly;
    expect(febMonthly).toHaveLength(15);
    expect(febMonthly[0].period).toBe('2025-12');
    expect(febMonthly[1].period).toBe('2026-01');
    expect(febMonthly[febMonthly.length - 1]).toEqual({ period: '2027-02', mom: -1.2 });

    // Non-contiguous gap between existing history and incoming window is never stitched into a broken chain
    const gappedSnapshot = {
      runs: [
        {
          date: '2028-06-01',
          sources: {
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                monthly_series: [
                  { period: '2028-06', wt_mom: 1.0, wt_yoy: 20.0, tuik_mom: null, tuik_yoy: null, prelim: true },
                ],
                subgroup_monthly_series: {
                  apparel: makeSeries('Giyim', 5, ['2028-05', '2028-06'], 1.0),
                },
              },
            },
          },
        },
      ],
    };
    const syncedGap = syncSnapshotsToWebTufe(gappedSnapshot, syncedFeb.updatedWebTufe);
    const gapMonthly = syncedGap.updatedWebTufe.webtufe_apparel_subgroups_monthly_latest[0].monthly;
    expect(gapMonthly.map((m: { period: string }) => m.period)).toEqual(['2028-05', '2028-06']);
  });
});

describe('writeTextAtomic, writeJsonAtomic, loadQuarantineStore & formatPricesJson', () => {
  it('writes atomically, creates/cleans .bak on overwrite, and cleans temp file on write error', async () => {
    const dir = await makeTempDir('hpi-atomic-');
    const nestedFile = join(dir, 'sub', 'data.json');

    // Initial write creates parent directories
    writeJsonAtomic(nestedFile, { version: 1 });
    expect(JSON.parse(await readFile(nestedFile, 'utf8'))).toEqual({ version: 1 });

    // Overwrite existing file with backup: true -> updates file and removes .bak & .tmp-*
    writeTextAtomic(nestedFile, '{"version":2}\n', { backup: true });
    expect(JSON.parse(await readFile(nestedFile, 'utf8'))).toEqual({ version: 2 });
    const filesAfterSuccess = await readdir(join(dir, 'sub'));
    expect(filesAfterSuccess).toEqual(['data.json']);

    // Failure case 1: `${target}.bak` is a directory so copyFileSync fails during backup creation
    // Existing target file stays intact and temp file is cleaned up
    const bakBlockerDir = `${nestedFile}.bak`;
    await mkdir(bakBlockerDir);
    expect(() => writeTextAtomic(nestedFile, '{"version":3}\n', { backup: true })).toThrow(
      /Atomik yazma başarısız/i
    );
    expect(JSON.parse(await readFile(nestedFile, 'utf8'))).toEqual({ version: 2 });
    const filesAfterBakErr = await readdir(join(dir, 'sub'));
    expect(filesAfterBakErr.some((f) => f.startsWith('.tmp-'))).toBe(false);

    // Failure case 2: target path itself is a directory (backup: false) -> renameSync fails & temp file cleaned up
    const targetIsDir = join(dir, 'dir-target');
    await mkdir(targetIsDir);
    expect(() => writeJsonAtomic(targetIsDir, { fail: true }, { backup: false })).toThrow(
      /Atomik yazma başarısız/i
    );
    const rootFiles = await readdir(dir);
    expect(rootFiles.some((f) => f.startsWith('.tmp-'))).toBe(false);
  });

  it('loads valid/missing quarantine stores and rejects corrupt JSON or invalid schema', async () => {
    const dir = await makeTempDir('hpi-quarantine-');

    const missing = await loadQuarantineStore(join(dir, 'missing.json'));
    expect(missing).toMatchObject({ schema_version: 1, anomalies: [] });

    const validPath = join(dir, 'valid.json');
    await writeFile(
      validPath,
      JSON.stringify({ schema_version: 1, anomalies: [{ itemId: 'x', status: 'pending_review' }] }),
      'utf8'
    );
    const loaded = await loadQuarantineStore(validPath);
    expect(loaded.anomalies).toHaveLength(1);
    expect(loaded.anomalies[0].itemId).toBe('x');

    const corruptPath = join(dir, 'corrupt.json');
    await writeFile(corruptPath, '{ bad json', 'utf8');
    await expect(loadQuarantineStore(corruptPath)).rejects.toThrow(/bozuk JSON/i);

    const badSchemaPath = join(dir, 'bad-schema.json');
    await writeFile(badSchemaPath, JSON.stringify({ anomalies: 'not-array' }), 'utf8');
    await expect(loadQuarantineStore(badSchemaPath)).rejects.toThrow(/şeması geçersiz/i);
  });

  it('formats prices.json with single-line observation entries, 2-space indent, and valid JSON round-trip', () => {
    const sample = {
      metadata: { emptyObj: {}, emptyArr: [] },
      categories: {
        kampus_yeme_icme: {
          items: [
            {
              id: 'item_a',
              tags: ['a', 'b'],
              observations: [
                { date: '2026-12-01', price: 60, confidence: 'verified' },
                { date: '2026-12-15', price: 65, confidence: 'verified', note: 'Test' },
              ],
            },
          ],
        },
      },
    };

    const formatted = formatPricesJson(sample);
    expect(JSON.parse(formatted)).toEqual(sample);
    expect(formatted).toContain('"emptyObj": {}');
    expect(formatted).toContain('"emptyArr": []');
    // Each observation object must be rendered on a single compact line
    expect(formatted).toContain(
      '          { "date": "2026-12-01", "price": 60, "confidence": "verified" },'
    );
    expect(formatted).toContain(
      '          { "date": "2026-12-15", "price": 65, "confidence": "verified", "note": "Test" }'
    );
  });
});

describe('Runtime JSON schema guards (src/data/schemas.ts)', () => {
  it('validates live repository JSON datasets (webtufe_and_weights, prices, survey/weights)', () => {
    const webtufe = parseWebTufeDataset(webtufeJson);
    expect(webtufe.metadata?.schema_version).toBe(2);
    expect(webtufe.metadata?.as_of_period).toBe(webtufe.metadata?.latest_webtufe_period);
    expect(webtufe.webtufe_monthly.length).toBeGreaterThanOrEqual(12);

    const prices = parsePricesDataset(pricesJson);
    expect(Object.keys(prices.categories).length).toBeGreaterThan(0);

    const survey = parseSurveyWeightsDataset(surveyWeightsJson);
    expect(['collecting', 'active']).toContain(survey.status);
    expect(survey.min_responses).toBeGreaterThan(0);

    expect(getLatestWebTufeFoodSubgroups(webtufe).length).toBeGreaterThanOrEqual(10);
    expect(getLatestWebTufeApparelSubgroupsMonthly(webtufe).length).toBe(5);
    expect(getLatestWebTufeAlctobSubgroupsMonthly(webtufe).length).toBe(4);
    expect(getLatestWebTufeCommsSubgroupsMonthly(webtufe).length).toBeGreaterThanOrEqual(3);
    expect(getLatestWebTufeSubgroupsSummary(webtufe, 'food').length).toBeGreaterThanOrEqual(10);
    expect(getLatestWebTufeSubgroupsSummary(webtufe, 'comms').length).toBeGreaterThanOrEqual(3);
  });

  it('validates primitive, GroupId, and ConfidenceLevel guards accurately', () => {
    for (const gid of GROUP_IDS) {
      expect(isGroupId(gid)).toBe(true);
    }
    expect(isGroupId('unknown_group')).toBe(false);
    expect(isGroupId(null)).toBe(false);
    expect(isGroupId(123)).toBe(false);

    for (const conf of CONFIDENCE_LEVELS) {
      expect(isConfidenceLevel(conf)).toBe(true);
    }
    expect(isConfidenceLevel('unverified')).toBe(false);
    expect(isConfidenceLevel(undefined)).toBe(false);

    expect(isPlainRecord({ a: 1 })).toBe(true);
    expect(isPlainRecord(null)).toBe(false);
    expect(isPlainRecord([])).toBe(false);
    expect(isPlainRecord('str')).toBe(false);

    expect(isFiniteNumber(0)).toBe(true);
    expect(isFiniteNumber(-12.5)).toBe(true);
    expect(isFiniteNumber(Number.NaN)).toBe(false);
    expect(isFiniteNumber(Number.POSITIVE_INFINITY)).toBe(false);
    expect(isFiniteNumber('10')).toBe(false);

    expect(isValidPeriod('2026-01')).toBe(true);
    expect(isValidPeriod('2027-12')).toBe(true);
    expect(isValidPeriod('2026-00')).toBe(false);
    expect(isValidPeriod('2026-13')).toBe(false);
    expect(isValidPeriod('2026-1')).toBe(false);
    expect(isValidPeriod(202612)).toBe(false);

    expect(isValidIsoDate('2026-12-30')).toBe(true);
    expect(isValidIsoDate('2026-02-01')).toBe(true);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('2026-12-32')).toBe(false);
    expect(isValidIsoDate('2026-12')).toBe(false);
    expect(isValidIsoDate(null)).toBe(false);
  });

  it('prefers *_latest keys over legacy *_dec_2026 aliases, falls back cleanly, and filters malformed entries', () => {
    const validSub = { name: 'Latest Ekmek', weight: 2.5, mom: 1.2, yoy: 30.1, yoy_contrib: 0.4 };
    const legacySub = { name: 'Legacy Ekmek', weight: 2.5, mom: 1.0, yoy: 29.0, yoy_contrib: 0.3 };
    const invalidSub = { name: '', weight: -1, mom: 1.0, yoy: 10, yoy_contrib: 0 };

    const validMonthly = {
      ...validSub,
      name: 'Latest Giyim',
      monthly: [
        { period: '2026-11', mom: 0.5 },
        { period: '2026-12', mom: 1.1 },
      ],
    };
    const legacyMonthly = {
      ...legacySub,
      name: 'Legacy Giyim',
      monthly: [{ period: '2026-12', mom: 0.8 }],
    };

    // Prefers *_latest and drops invalid entries
    const bothPresent = {
      webtufe_food_subgroups_latest: [validSub, invalidSub],
      webtufe_food_subgroups_dec_2026: [legacySub],
      webtufe_apparel_subgroups_monthly_latest: [validMonthly, { ...validMonthly, monthly: [] }],
      webtufe_apparel_subgroups_monthly_dec_2026: [legacyMonthly],
    };
    expect(getLatestWebTufeFoodSubgroups(bothPresent)).toEqual([validSub]);
    expect(getLatestWebTufeApparelSubgroupsMonthly(bothPresent)).toEqual([validMonthly]);

    // Falls back to *_dec_2026 when *_latest is missing
    const legacyOnly = {
      webtufe_food_subgroups_dec_2026: [legacySub],
      webtufe_alctob_subgroups_monthly_dec_2026: [legacyMonthly],
    };
    expect(getLatestWebTufeFoodSubgroups(legacyOnly)).toEqual([legacySub]);
    expect(getLatestWebTufeAlctobSubgroupsMonthly(legacyOnly)).toEqual([legacyMonthly]);

    // Handles non-objects and missing keys safely
    expect(getLatestWebTufeFoodSubgroups(null)).toEqual([]);
    expect(getLatestWebTufeCommsSubgroupsMonthly({})).toEqual([]);
    expect(getLatestWebTufeSubgroupsSummary('bad', 'apparel')).toEqual([]);
  });

  it('rejects malformed Web TÜFE, prices, and survey datasets with descriptive errors', () => {
    expect(isWebTufeMonthlyPoint({ period: '2026-12', mom: 1.5 })).toBe(true);
    expect(isWebTufeMonthlyPoint({ period: 'bad', mom: 1.5 })).toBe(false);
    expect(isWebTufeMonthlyPoint(null)).toBe(false);

    expect(isWebTufeSubgroup(null)).toBe(false);
    expect(isWebTufeMonthlySubgroup({ name: 'A', weight: 1, mom: 1, yoy: 2, yoy_contrib: 0, monthly: [] })).toBe(false);
    expect(isWebTufeMonthlySubgroup(null)).toBe(false);

    expect(isWebTufeExcludedGroup({ name: 'Sağlık', weight: 2.79 })).toBe(true);
    expect(isWebTufeExcludedGroup({ name: '', weight: 2.79 })).toBe(false);
    expect(isWebTufeExcludedGroup(null)).toBe(false);

    expect(isWebTufeMonthlyRow({ period: '2026-12', wt_mom: 1.5, prelim: true, tuik_mom: null })).toBe(true);
    expect(isWebTufeMonthlyRow({ period: '2025-01', wt_mom: null, tuik_mom: 5.03, tuik_yoy: 42.12 })).toBe(true);
    expect(isWebTufeMonthlyRow({ period: '2025-01', wt_mom: null, tuik_mom: null, tuik_yoy: null })).toBe(false);
    expect(isWebTufeMonthlyRow({ period: '2025-02', wt_mom: null, tuik_mom: 2.27, tuik_yoy: 39.05 })).toBe(false);
    expect(isWebTufeMonthlyRow({ period: '2026-12', wt_mom: 1.5, prelim: 'yes' })).toBe(false);
    expect(isWebTufeMonthlyRow({ period: '2026-12', wt_mom: 1.5, tuik_mom: 'bad' })).toBe(false);
    expect(isWebTufeMonthlyRow({ period: 'bad', wt_mom: 1.5 })).toBe(false);
    expect(isWebTufeMonthlyRow(null)).toBe(false);

    expect(isWebTufeDataset(null)).toBe(false);
    expect(isWebTufeDataset({ metadata: 'bad', tuik_2026_weights: { covered_total: 83.7, excluded_groups: [] }, webtufe_monthly: [{ period: '2026-12', wt_mom: 1 }] })).toBe(false);
    expect(isWebTufeDataset({ tuik_2026_weights: null, webtufe_monthly: [] })).toBe(false);
    expect(isWebTufeDataset({ tuik_2026_weights: { covered_total: 'x', excluded_groups: [] }, webtufe_monthly: [] })).toBe(false);
    expect(isWebTufeDataset({ tuik_2026_weights: { covered_total: 83.7, excluded_groups: [null] }, webtufe_monthly: [{ period: '2026-12', wt_mom: 1 }] })).toBe(false);
    expect(isWebTufeDataset({ tuik_2026_weights: { covered_total: 83.7, excluded_groups: [] }, webtufe_monthly: [] })).toBe(false);
    expect(() => parseWebTufeDataset({ invalid: true })).toThrow(/Invalid webtufe_and_weights\.json/);

    expect(isRawPriceObservation({ date: '2026-12-01', price: 50, confidence: 'verified' })).toBe(true);
    expect(isRawPriceObservation({ date: '2026-12-01', price: 0, confidence: 'verified' })).toBe(false);
    expect(isRawPriceObservation({ date: '2026-12-01', price: 50, confidence: 'bad' })).toBe(false);
    expect(isRawPriceObservation(null)).toBe(false);

    expect(isRawPriceItem({ id: 'x', name: 'Test', observations: [] })).toBe(true);
    expect(isRawPriceItem({ id: '', name: 'Test', observations: [] })).toBe(false);
    expect(isRawPriceItem(null)).toBe(false);

    expect(isRawPriceCategory({ label: 'Reference only' })).toBe(true);
    expect(isRawPriceCategory({ items: 'not-array' })).toBe(false);
    expect(isRawPriceCategory(null)).toBe(false);

    expect(isPricesDataset(null)).toBe(false);
    expect(isPricesDataset({ metadata: 'bad', categories: { a: { items: [] } } })).toBe(false);
    expect(isPricesDataset({ categories: null })).toBe(false);
    expect(isPricesDataset({ categories: {} })).toBe(false);
    expect(() => parsePricesDataset({})).toThrow(/Invalid prices\.json/);

    expect(isSurveyUncertaintyEntry({ mean: 10, median: 9, std_dev: 2 })).toBe(true);
    expect(isSurveyUncertaintyEntry({ mean: 10, median: 'x' })).toBe(false);
    expect(isSurveyUncertaintyEntry(null)).toBe(false);

    expect(isSurveyWeightsDataset(null)).toBe(false);
    expect(isSurveyWeightsDataset({ schema_version: '1', response_count: 1, min_responses: 50, status: 'collecting', weights: null })).toBe(false);
    expect(isSurveyWeightsDataset({ generated_at: 123, response_count: 1, min_responses: 50, status: 'collecting', weights: null })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: -1, min_responses: 50, status: 'collecting', weights: null })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 0, status: 'collecting', weights: null })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 50, status: 'paused', weights: null })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 50, status: 'collecting', method: 99, weights: null })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 50, status: 'active', weights: {} })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 50, status: 'collecting', weights: null, preliminary_weights: { gida: -5 } })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 50, status: 'collecting', weights: null, uncertainty: 'bad' })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 1, min_responses: 50, status: 'collecting', weights: null, uncertainty: { gida: { mean: 'bad' } } })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 50, min_responses: 50, status: 'active', weights: { gida: 100 }, generated_at: null, preliminary_weights: null, uncertainty: null })).toBe(true);
    expect(isSurveyWeightsDataset({ response_count: 50, min_responses: 50, status: 'active', weight_effective_from: '2027-01', weights: { gida: 100 } })).toBe(true);
    expect(isSurveyWeightsDataset({ response_count: 50, min_responses: 50, status: 'active', weight_effective_from: null, weights: { gida: 100 } })).toBe(true);
    expect(isSurveyWeightsDataset({ response_count: 50, min_responses: 50, status: 'active', weight_effective_from: '2027-13', weights: { gida: 100 } })).toBe(false);
    expect(isSurveyWeightsDataset({ response_count: 50, min_responses: 50, status: 'active', weight_effective_from: 202701, weights: { gida: 100 } })).toBe(false);
    expect(() => parseSurveyWeightsDataset({ status: 'bad' })).toThrow(/Invalid survey\/weights\.json/);
  });

  it('syncs renamed sok_pilic_bonfile_kg ("Gedik Piliç Tavuk Bonfile Kg"), excludes Parmak Bonfile, and skips out-of-stock SKUs (Issue #49)', () => {
    const pricesDoc = makeBasePricesDoc(
      [{ date: '2026-12-01', price: 70, confidence: 'verified' }],
      {
        sok_market: {
          label: 'ŞOK Market',
          items: [
            {
              id: 'sok_pilic_bonfile_kg',
              name: 'Gedik Piliç Bonfile (1 kg)',
              observations: [{ date: '2026-12-20', price: 329, confidence: 'verified' }],
            },
          ],
        },
      }
    );

    // 1) Sampled products fallback: skips Parmak Bonfile (520630) and OOS item, matches renamed 461931
    const snapSampled = {
      runs: [
        {
          date: '2026-12-31',
          sources: {
            sok_market: {
              status: 'ok',
              data: {
                tracked_items: {},
                sampled_products: [
                  {
                    id: '520630',
                    name: 'Gedik Piliç Tavuk Parmak Bonfile kg',
                    price_try: 299,
                    in_stock: true,
                    url: 'https://www.sokmarket.com.tr/gedik-pilic-tavuk-parmak-bonfile-kg-p-520630',
                  },
                  {
                    id: '461931',
                    name: 'Gedik Piliç Tavuk Bonfile Kg',
                    price_try: 349,
                    in_stock: true,
                    url: 'https://www.sokmarket.com.tr/gedik-pilic-tavuk-bonfile-kg-p-461931',
                  },
                ],
              },
            },
          },
        },
      ],
    };
    const resSampled = syncSnapshotsToPrices(snapSampled, pricesDoc);
    expect(resSampled.changed).toBe(true);
    expect(resSampled.updatedPrices.categories.sok_market.items[0].observations.at(-1)).toMatchObject({
      date: '2026-12-31',
      price: 349,
      source: 'https://www.sokmarket.com.tr/gedik-pilic-tavuk-bonfile-kg-p-461931',
    });

    // 2) Out-of-stock record must never be synced into prices.json
    const snapOos = {
      runs: [
        {
          date: '2026-12-31',
          sources: {
            sok_market: {
              status: 'ok',
              data: {
                tracked_items: {
                  sok_pilic_bonfile_kg: {
                    id: '461931',
                    name: 'Gedik Piliç Tavuk Bonfile Kg',
                    price_try: 349,
                    in_stock: false,
                  },
                },
                sampled_products: [
                  {
                    id: '461931',
                    name: 'Gedik Piliç Tavuk Bonfile Kg',
                    price_try: 349,
                    in_stock: false,
                  },
                ],
              },
            },
          },
        },
      ],
    };
    const resOos = syncSnapshotsToPrices(snapOos, pricesDoc);
    expect(resOos.changed).toBe(false);
    expect(resOos.updatedPrices.categories.sok_market.items[0].observations).toHaveLength(1);
  });
});
