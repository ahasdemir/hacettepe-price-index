import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import { loadSnapshotStore } from '../scripts/collect_prices.mjs';
import {
  detectTariffAlerts,
  mergeQuarantineAnomalies,
  syncSnapshotsToPrices,
  syncSnapshotsToWebTufe,
} from '../scripts/sync_snapshots_to_prices.mjs';
import {
  validatePrices,
  validateSnapshots,
  validateSurveyWeights,
  validateWebTufeAndWeights,
} from '../scripts/validate_data.mjs';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');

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

async function loadRepoJson<T = Record<string, unknown>>(relPath: string): Promise<T> {
  const raw = await readFile(resolve(REPO_ROOT, relPath), 'utf8');
  return JSON.parse(raw) as T;
}

describe('sync_snapshots_to_prices.mjs', () => {
  const makeBasePricesDoc = () => ({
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
            observations: [
              { date: '2026-12-01', price: 60, confidence: 'verified' },
            ],
          },
        ],
      },
    },
  });

  it('quarantines >2.5x single-step price jumps instead of writing them into prices.json and deduplicates pending_review records', () => {
    const pricesDoc = makeBasePricesDoc();
    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-10',
          sources: {
            cati_acik_bufe: {
              status: 'ok',
              data: { meal_100g_try: 200 }, // 3.33x jump (> 2.5x), inside [15, 500] bounds
            },
          },
        },
      ],
    };

    const { updatedPrices, changed, report } = syncSnapshotsToPrices(
      snapshotsDoc,
      pricesDoc
    );

    expect(changed).toBe(false);
    expect(report.inserted).toHaveLength(0);
    expect(report.updated).toHaveLength(0);
    expect(report.anomalies_quarantined).toBe(1);
    expect(report.anomalies).toHaveLength(1);
    expect(report.anomalies[0]).toMatchObject({
      date: '2026-12-10',
      itemId: 'parlar_cati_acik_bufe_yemek',
      prevPrice: 60,
      nextPrice: 200,
      kind: 'single_step_ratio',
    });

    // prices.json must remain untouched
    const obs =
      updatedPrices.categories.kampus_yeme_icme.items[0].observations;
    expect(obs).toHaveLength(1);
    expect(obs[0].price).toBe(60);

    // First merge into quarantine store
    const firstMerge = mergeQuarantineAnomalies(
      { anomalies: [] },
      report.anomalies,
      '2026-12-10T07:00:00.000Z'
    );
    expect(firstMerge.changed).toBe(true);
    expect(firstMerge.added).toHaveLength(1);
    expect(firstMerge.totalPending).toBe(1);
    expect(firstMerge.updatedStore.anomalies[0]).toMatchObject({
      date: '2026-12-10',
      itemId: 'parlar_cati_acik_bufe_yemek',
      prevPrice: 60,
      nextPrice: 200,
      status: 'pending_review',
    });

    // Second merge with identical anomaly must deduplicate
    const secondMerge = mergeQuarantineAnomalies(
      firstMerge.updatedStore,
      report.anomalies,
      '2026-12-11T07:00:00.000Z'
    );
    expect(secondMerge.changed).toBe(false);
    expect(secondMerge.added).toHaveLength(0);
    expect(secondMerge.totalPending).toBe(1);
    expect(secondMerge.updatedStore.anomalies).toHaveLength(1);
  });

  it('is strictly idempotent when the same valid snapshot is applied twice', () => {
    const pricesDoc = makeBasePricesDoc();
    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-15',
          sources: {
            cati_acik_bufe: {
              status: 'ok',
              data: { meal_100g_try: 72 }, // 1.2x normal price increase
            },
          },
        },
      ],
    };

    const first = syncSnapshotsToPrices(snapshotsDoc, pricesDoc);
    expect(first.changed).toBe(true);
    expect(first.report.inserted).toHaveLength(1);
    expect(
      first.updatedPrices.categories.kampus_yeme_icme.items[0].observations
    ).toHaveLength(2);

    const second = syncSnapshotsToPrices(snapshotsDoc, first.updatedPrices);
    expect(second.changed).toBe(false);
    expect(second.report.inserted).toHaveLength(0);
    expect(second.report.updated).toHaveLength(0);
    expect(second.report.skipped_same_date).toBeGreaterThanOrEqual(1);
  });

  it('adds future Web TÜFE month (2027-01) as prelim and clears prelim once official TÜİK figures arrive', () => {
    const baseWebTufe = {
      metadata: {
        fetched_at: '2026-12-20',
        latest_webtufe_period: '2026-12',
      },
      webtufe_monthly: [
        {
          period: '2026-12',
          tuik_mom: 1.5,
          wt_mom: 1.8,
          tuik_yoy: 31.2,
          wt_yoy: 32.4,
          food_tuik_mom: null,
          food_tuik_yoy: null,
          food_wt_mom: 2.1,
          food_wt_yoy: 34.0,
          apparel_wt_mom: 0.4,
          apparel_wt_yoy: 21.0,
          apparel_tuik_yoy: null,
          comms_wt_mom: 0.9,
          comms_wt_yoy: 25.0,
          comms_tuik_yoy: null,
          alctob_wt_mom: 0.2,
          alctob_wt_yoy: 29.0,
          alctob_tuik_yoy: null,
        },
      ],
    };

    // Step 1: January 2027 preliminary Web TÜFE run (TÜİK not yet released)
    const janPrelimSnap = {
      runs: [
        {
          date: '2027-01-20',
          sources: {
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                monthly_series: [
                  {
                    period: '2027-01',
                    wt_mom: 3.1,
                    wt_yoy: 31.8,
                    tuik_mom: null,
                    tuik_yoy: null,
                    food_wt_mom: 3.4,
                    food_wt_yoy: 33.5,
                    apparel_wt_mom: -1.1,
                    apparel_wt_yoy: 20.1,
                    comms_wt_mom: 2.2,
                    comms_wt_yoy: 26.0,
                    alctob_wt_mom: 4.5,
                    alctob_wt_yoy: 30.2,
                    prelim: true,
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const afterJan = syncSnapshotsToWebTufe(janPrelimSnap, baseWebTufe);
    expect(afterJan.changed).toBe(true);
    expect(afterJan.report.periods_added).toEqual(['2027-01']);

    const janPrelimRow = afterJan.updatedWebTufe.webtufe_monthly.find(
      (r: { period: string }) => r.period === '2027-01'
    );
    expect(janPrelimRow).toBeDefined();
    expect(janPrelimRow.prelim).toBe(true);
    expect(janPrelimRow.tuik_mom).toBeNull();
    expect(janPrelimRow.wt_mom).toBe(3.1);

    // Step 2: February 2027 run backfills official TÜİK January 2027 figures
    const febBackfillSnap = {
      runs: [
        {
          date: '2027-02-05',
          sources: {
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                monthly_series: [
                  {
                    period: '2027-01',
                    wt_mom: 3.15,
                    wt_yoy: 31.85,
                    tuik_mom: 2.95,
                    tuik_yoy: 30.8,
                    food_wt_mom: 3.45,
                    food_wt_yoy: 33.6,
                    apparel_wt_mom: -1.1,
                    apparel_wt_yoy: 20.1,
                    comms_wt_mom: 2.2,
                    comms_wt_yoy: 26.0,
                    alctob_wt_mom: 4.5,
                    alctob_wt_yoy: 30.2,
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const afterFeb = syncSnapshotsToWebTufe(
      febBackfillSnap,
      afterJan.updatedWebTufe
    );
    expect(afterFeb.changed).toBe(true);
    expect(afterFeb.report.periods_updated).toContain('2027-01');

    const janFinalRow = afterFeb.updatedWebTufe.webtufe_monthly.find(
      (r: { period: string }) => r.period === '2027-01'
    );
    expect(janFinalRow.tuik_mom).toBe(2.95);
    expect(janFinalRow.tuik_yoy).toBe(30.8);
    expect(janFinalRow.prelim).toBeUndefined();
  });

  it('produces tariff alerts when Hacettepe SKSDB adds or modifies a PDF', () => {
    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-19',
          sources: {
            hacettepe_sksdb: {
              status: 'ok',
              data: {
                pages: {
                  barinma_ucretleri: {
                    pdf_links: [
                      {
                        url: 'https://sksdb.hacettepe.edu.tr/yurt_2025.pdf',
                        text: '2025-2026 Barınma Ücretleri',
                      },
                    ],
                  },
                },
                pdf_metadata: [
                  {
                    url: 'https://sksdb.hacettepe.edu.tr/yurt_2025.pdf',
                    text: '2025-2026 Barınma Ücretleri',
                    last_modified: 'Mon, 01 Sep 2025 10:00:00 GMT',
                    etag: '"v1"',
                    content_length: 120_000,
                  },
                ],
              },
            },
          },
        },
        {
          date: '2026-12-20',
          sources: {
            hacettepe_sksdb: {
              status: 'ok',
              data: {
                pages: {
                  barinma_ucretleri: {
                    pdf_links: [
                      {
                        url: 'https://sksdb.hacettepe.edu.tr/yurt_2025.pdf',
                        text: '2025-2026 Barınma Ücretleri',
                      },
                      {
                        url: 'https://sksdb.hacettepe.edu.tr/yurt_2026_rev.pdf',
                        text: '2026-2027 Güncel Yurt Ücretleri',
                      },
                    ],
                  },
                },
                pdf_metadata: [
                  {
                    url: 'https://sksdb.hacettepe.edu.tr/yurt_2025.pdf',
                    text: '2025-2026 Barınma Ücretleri',
                    last_modified: 'Sun, 20 Dec 2026 09:00:00 GMT',
                    etag: '"v2"',
                    content_length: 148_500,
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const alerts = detectTariffAlerts(snapshotsDoc);
    expect(alerts).toHaveLength(2);
    expect(alerts.some((a: { type: string }) => a.type === 'new_pdf_link')).toBe(
      true
    );
    expect(alerts.some((a: { type: string }) => a.type === 'modified_pdf')).toBe(
      true
    );

    const modAlert = alerts.find(
      (a: { type: string }) => a.type === 'modified_pdf'
    );
    expect(modAlert.changes.join(' ')).toContain('etag');
    expect(modAlert.changes.join(' ')).toContain('size');
  });
});

describe('validate_data.mjs', () => {
  it('validates all production data/ files with zero errors', async () => {
    const [snapshots, prices, webtufe, survey] = await Promise.all([
      loadRepoJson('data/automated_snapshots.json'),
      loadRepoJson('data/prices.json'),
      loadRepoJson('data/webtufe_and_weights.json'),
      loadRepoJson('data/survey/weights.json'),
    ]);

    const snapStats = validateSnapshots(snapshots);
    const priceStats = validatePrices(prices);
    const wtStats = validateWebTufeAndWeights(webtufe);
    const surveyStats = validateSurveyWeights(survey);

    expect(snapStats.runCount).toBeGreaterThan(0);
    expect(priceStats.itemCount).toBeGreaterThan(0);
    expect(priceStats.obsCount).toBeGreaterThan(0);
    expect(wtStats.monthCount).toBeGreaterThanOrEqual(12);
    expect(surveyStats.minResponses).toBe(50);
  });

  it('rejects weight sum != 100 (e.g. 105.0)', async () => {
    const webtufe = await loadRepoJson<any>('data/webtufe_and_weights.json');
    const broken = structuredClone(webtufe);
    const firstKey = Object.keys(
      broken.academic_student_weights.normalized_weights
    )[0];
    broken.academic_student_weights.normalized_weights[firstKey] += 5.0;

    expect(() => validateWebTufeAndWeights(broken)).toThrow(/100\.00/);
  });

  it('rejects missing month (period gap) in webtufe_monthly', async () => {
    const webtufe = await loadRepoJson<any>('data/webtufe_and_weights.json');
    const broken = structuredClone(webtufe);
    // Remove an interior month to break monthly continuity
    broken.webtufe_monthly.splice(3, 1);

    expect(() => validateWebTufeAndWeights(broken)).toThrow(/süreklilik kopuk/i);
  });

  it('rejects invalid confidence enum in prices.json', async () => {
    const prices = await loadRepoJson<any>('data/prices.json');
    const broken = structuredClone(prices);
    const firstCat = Object.values(broken.categories)[0] as any;
    firstCat.items[0].observations[0].confidence = 'unverified_rumor';

    expect(() => validatePrices(broken)).toThrow(/confidence/i);
  });

  it('rejects negative price in prices.json', async () => {
    const prices = await loadRepoJson<any>('data/prices.json');
    const broken = structuredClone(prices);
    const firstCat = Object.values(broken.categories)[0] as any;
    firstCat.items[0].observations[0].price = -25;

    expect(() => validatePrices(broken)).toThrow(/fiyat/i);
  });
});

describe('collect_prices.mjs', () => {
  it('throws on corrupted JSON in loadSnapshotStore instead of silently resetting history', async () => {
    const dir = await makeTempDir('hpi-corrupt-snap-');
    const badJsonPath = join(dir, 'corrupt.json');
    await writeFile(badJsonPath, '{ "runs": [ broken json', 'utf8');

    await expect(loadSnapshotStore(badJsonPath)).rejects.toThrow(/bozuk JSON/i);

    const invalidSchemaPath = join(dir, 'invalid-schema.json');
    await writeFile(invalidSchemaPath, JSON.stringify({ foo: 'bar' }), 'utf8');
    await expect(loadSnapshotStore(invalidSchemaPath)).rejects.toThrow(
      /şeması geçersiz/i
    );

    // Non-existent file (ENOENT) should cleanly initialize an empty store
    const missingPath = join(dir, 'does-not-exist.json');
    const fresh = await loadSnapshotStore(missingPath);
    expect(fresh.runs).toEqual([]);
  });
});

describe('aggregate_survey_weights.mjs', () => {
  const scriptPath = resolve(REPO_ROOT, 'scripts/aggregate_survey_weights.mjs');

  const makeResponse = (id: string, shares: Record<string, number>) => ({
    id,
    submitted_at: '2026-12-20T12:00:00Z',
    total_try: 14500,
    shares,
  });

  it('deduplicates, skips corrupt JSON, stays collecting below threshold, and activates with exact 100.00 sum + 95% CI when --min-responses 3', async () => {
    const dir = await makeTempDir('hpi-survey-agg-');
    const responsesDir = join(dir, 'responses');
    const outputCollecting = join(dir, 'weights-collecting.json');
    const outputActive = join(dir, 'weights-active.json');

    await writeFile(
      join(dir, 'placeholder.txt'),
      'ensure dir exists',
      'utf8'
    );
    const { mkdir } = await import('node:fs/promises');
    await mkdir(responsesDir, { recursive: true });

    const r1 = makeResponse('resp-001', {
      gida: 20,
      ulastirma: 10,
      barinma: 30,
      yemekhane_kafe: 15,
      giyim: 8,
      spor_kultur: 3,
      iletisim: 4,
      alkol_tutun: 5,
      egitim: 5,
    });
    const r2 = makeResponse('resp-002', {
      gida: 18,
      ulastirma: 12,
      barinma: 28,
      yemekhane_kafe: 17,
      giyim: 10,
      spor_kultur: 2,
      iletisim: 3,
      alkol_tutun: 6,
      egitim: 4,
    });
    const r3 = makeResponse('resp-003', {
      gida: 22,
      ulastirma: 8,
      barinma: 32,
      yemekhane_kafe: 13,
      giyim: 9,
      spor_kultur: 4,
      iletisim: 3,
      alkol_tutun: 4,
      egitim: 5,
    });

    await Promise.all([
      writeFile(join(responsesDir, 'r1.json'), JSON.stringify(r1), 'utf8'),
      writeFile(join(responsesDir, 'r2.json'), JSON.stringify(r2), 'utf8'),
      writeFile(join(responsesDir, 'r3.json'), JSON.stringify(r3), 'utf8'),
      // Duplicate of resp-003 (must be ignored)
      writeFile(join(responsesDir, 'r3-dup.json'), JSON.stringify(r3), 'utf8'),
      // Corrupt JSON (must be skipped safely)
      writeFile(join(responsesDir, 'corrupt.json'), '{ invalid json !!!', 'utf8'),
    ]);

    // 1) Default threshold (min_responses = 50) -> status = 'collecting'
    await execFileAsync(process.execPath, [
      scriptPath,
      '--responses-dir',
      responsesDir,
      '--output',
      outputCollecting,
    ]);

    const collectingDoc = JSON.parse(await readFile(outputCollecting, 'utf8'));
    expect(collectingDoc.status).toBe('collecting');
    expect(collectingDoc.response_count).toBe(3);
    expect(collectingDoc.min_responses).toBe(50);
    expect(collectingDoc.weights).toBeNull();
    expect(collectingDoc.preliminary_weights).toBeTruthy();

    const prelimSum = Object.values(
      collectingDoc.preliminary_weights as Record<string, number>
    ).reduce((acc, v) => acc + v, 0);
    expect(Math.abs(prelimSum - 100)).toBeLessThanOrEqual(0.001);

    // 2) Threshold = 3 (--min-responses 3) -> status = 'active'
    await execFileAsync(process.execPath, [
      scriptPath,
      '--responses-dir',
      responsesDir,
      '--output',
      outputActive,
      '--min-responses',
      '3',
    ]);

    const activeDoc = JSON.parse(await readFile(outputActive, 'utf8'));
    expect(activeDoc.status).toBe('active');
    expect(activeDoc.response_count).toBe(3);
    expect(activeDoc.min_responses).toBe(3);
    expect(activeDoc.weights).toBeTruthy();
    expect(activeDoc.preliminary_weights).toBeUndefined();

    const activeSum = Object.values(
      activeDoc.weights as Record<string, number>
    ).reduce((acc, v) => acc + v, 0);
    expect(Math.abs(activeSum - 100)).toBeLessThanOrEqual(0.001);

    // Verify 95% confidence intervals exist and are well-formed for every group
    for (const groupKey of Object.keys(activeDoc.weights)) {
      const stats = activeDoc.uncertainty[groupKey];
      expect(stats).toBeDefined();
      expect(Number.isFinite(stats.mean)).toBe(true);
      expect(Number.isFinite(stats.median)).toBe(true);
      expect(Number.isFinite(stats.std_dev)).toBe(true);
      expect(Number.isFinite(stats.se)).toBe(true);
      expect(Number.isFinite(stats.ci95_margin)).toBe(true);
      expect(stats.ci95_low).toBeGreaterThanOrEqual(0);
      expect(stats.ci95_high).toBeLessThanOrEqual(100);
      expect(stats.ci95_low).toBeLessThanOrEqual(stats.mean);
      expect(stats.ci95_high).toBeGreaterThanOrEqual(stats.mean);
    }

    // Active output must also satisfy validateSurveyWeights
    expect(() => validateSurveyWeights(activeDoc)).not.toThrow();
  });
});
