import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  buildElementaryBaskets,
  computeJevonsElementaryIndex,
  extractOfisgrossCategoryProducts,
  loadSnapshotStore,
  OFISGROSS_ELEMENTARY_BASKETS,
  SOK_ELEMENTARY_BASKETS,
  SOK_TRACKED_SPECS,
} from '../scripts/collect_prices.mjs';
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
  it('ignores header mega-menu promo acrylic paint links and extracts real stationery inside <main> on OfisGross', () => {
    const sampleHtml = `
      <html>
        <header>
          <a href="/urun/artdeco-akrilik-boya" title="ARTDECO 140 ML AKRİLİK BOYA">65,00 TL</a>
        </header>
        <main>
          <div class="product">
            <a href="/urun/navigator-a4-80-gr-500lu-pk" title="NAVİGATOR A4 80 GR 500LU PK">
              <span>225,00 TL</span>
            </a>
          </div>
          <div class="product">
            <a href="/urun/pentonic-tukenmez-kalem-siyah-0-7-mm-7024-14131" title="PENTONİC TÜKENMEZ KALEM SİYAH 0.7 MM 7024">
              <span>30,00 TL</span>
            </a>
          </div>
        </main>
      </html>
    `;
    const products = extractOfisgrossCategoryProducts(
      sampleHtml,
      'https://www.ofisgross.com.tr/kategori/fotokopi-kagitlari'
    );
    expect(products).toHaveLength(2);
    expect(products.some((p: { name: string }) => /AKRİLİK BOYA/i.test(p.name))).toBe(false);
    expect(products[0]).toMatchObject({
      name: 'NAVİGATOR A4 80 GR 500LU PK',
      price_try: 225,
      url: 'https://www.ofisgross.com.tr/urun/navigator-a4-80-gr-500lu-pk',
    });
  });

  it('syncs OfisGross stationery and new ŞOK staple SKUs into prices.json', () => {
    const pricesDoc = {
      metadata: {
        project: 'hacettepe-price-index',
        generated_at: '2026-12-22',
        currency: 'TRY',
        coverage: '2022-09 to 2026-12',
      },
      categories: {
        sok_market: {
          label: 'ŞOK Market',
          items: [
            {
              id: 'sok_mis_beyaz_peynir_500g',
              name: 'Mis Tam Yağlı Beyaz Peynir 500 g',
              observations: [{ date: '2026-12-22', price: 112, confidence: 'verified' }],
            },
          ],
        },
        kirtasiye_ofisgross: {
          label: 'Kırtasiye',
          items: [
            {
              id: 'ofisgross_a4_fotokopi_500lu',
              name: 'Navigator A4',
              observations: [{ date: '2026-12-22', price: 225, confidence: 'verified' }],
            },
          ],
        },
      },
    };
    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-28',
          sources: {
            sok_market: {
              status: 'ok',
              data: {
                tracked_items: {
                  sok_mis_beyaz_peynir_500g: {
                    name: 'Mis Tam Yağlı Beyaz Peynir 500 g',
                    price_try: 119.5,
                    url: 'https://www.sokmarket.com.tr/mis-beyaz-peynir',
                  },
                },
              },
            },
            ofisgross: {
              status: 'ok',
              data: {
                tracked_items: {
                  ofisgross_a4_fotokopi_500lu: {
                    name: 'NAVİGATOR A4 80 GR 500LU PK',
                    price_try: 240,
                    url: 'https://www.ofisgross.com.tr/urun/navigator-a4-80-gr-500lu-pk',
                  },
                },
              },
            },
          },
        },
      ],
    };

    const synced = syncSnapshotsToPrices(snapshotsDoc, pricesDoc);
    expect(synced.changed).toBe(true);
    expect(synced.report.inserted).toHaveLength(2);
    expect(synced.updatedPrices.categories.sok_market.items[0].observations.at(-1).price).toBe(119.5);
    expect(
      synced.updatedPrices.categories.kirtasiye_ofisgross.items[0].observations.at(-1).price
    ).toBe(240);
  });

  it('syncs ŞOK personal care & hygiene SKUs into kisisel_bakim_temizlik while excluding recycled toilet paper', () => {
    const pricesDoc = {
      metadata: {
        project: 'hacettepe-price-index',
        generated_at: '2026-12-22',
        currency: 'TRY',
        coverage: '2022-09 to 2026-12',
      },
      categories: {
        kisisel_bakim_temizlik: {
          label: 'Kişisel Bakım ve Temizlik',
          items: [
            {
              id: 'sok_elidor_sampuan_400ml',
              name: 'Elidor Şampuan 400 ml',
              observations: [{ date: '2026-12-22', price: 164, confidence: 'verified' }],
            },
            {
              id: 'sok_confort_tuvalet_kagidi_16li',
              name: "Confort Tuvalet Kağıdı 16'lı",
              observations: [{ date: '2026-12-22', price: 127, confidence: 'verified' }],
            },
          ],
        },
      },
    };

    const snapshotsDoc = {
      runs: [
        {
          date: '2026-12-29',
          sources: {
            sok_market: {
              status: 'ok',
              data: {
                tracked_items: {
                  sok_elidor_sampuan_400ml: {
                    name: 'Elidor Anında Onarıcı Bakım Şampuan 400 ml',
                    price_try: 175,
                    url: 'https://www.sokmarket.com.tr/elidor-aninda-onarici-bakim-sampuan-400-ml-p-2046',
                  },
                },
                sampled_products: [
                  {
                    name: "Confort Geri Dönüşümlü Tuvalet Kağıdı 16'lı",
                    price_try: 95,
                    url: 'https://www.sokmarket.com.tr/confort-geri-donusum',
                  },
                  {
                    name: "Confort Tuvalet Kağıdı 16'lı",
                    price_try: 135,
                    url: 'https://www.sokmarket.com.tr/confort-tuvalet-kagidi-16-li-p-541856',
                  },
                ],
              },
            },
          },
        },
      ],
    };

    const synced = syncSnapshotsToPrices(snapshotsDoc, pricesDoc);
    expect(synced.changed).toBe(true);
    expect(synced.report.inserted).toHaveLength(2);
    const items = synced.updatedPrices.categories.kisisel_bakim_temizlik.items;
    expect(items[0].observations.at(-1).price).toBe(175);
    expect(items[1].observations.at(-1).price).toBe(135);
  });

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

describe('Multi-SKU Jevons elementary baskets (collect_prices.mjs)', () => {
  it('computes exact matched-sample geometric mean relative and stays immune to stockouts & new SKUs', () => {
    const prev = [
      { key: 'id:101', name: 'Anadolu Mutfağı Kırmızı Mercimek 1 kg', price_try: 60 },
      { key: 'id:102', name: 'Anadolu Mutfağı Yeşil Mercimek 1 kg', price_try: 50 },
      { key: 'id:103', name: 'Anadolu Mutfağı Sarı Mercimek 1 kg', price_try: 80 },
    ];
    // id:101 went out of stock; id:104 is a new expensive SKU; id:102 rose +20%, id:103 flat (0%)
    const curr = [
      { key: 'id:102', name: 'Anadolu Mutfağı Yeşil Mercimek 1 kg', price_try: 60 }, // 1.20x
      { key: 'id:103', name: 'Anadolu Mutfağı Sarı Mercimek 1 kg', price_try: 80 }, // 1.00x
      { key: 'id:104', name: 'Organik İthal Mercimek 1 kg', price_try: 250 }, // unmatched new SKU
    ];

    const res = computeJevonsElementaryIndex(prev, curr);
    const expectedRelative = Math.sqrt(1.2 * 1.0); // geometric mean of matched SKUs
    expect(res.matched_count).toBe(2);
    expect(res.excluded_outliers).toBe(0);
    expect(res.prev_count).toBe(3);
    expect(res.curr_count).toBe(3);
    expect(res.relative).toBeCloseTo(expectedRelative, 5);
    expect(res.pct_change).toBeCloseTo((expectedRelative - 1) * 100, 1);
  });

  it('filters extreme single-SKU outliers outside [0.4x, 2.5x] and handles empty overlap cleanly', () => {
    const prev = [
      { key: 'id:1', name: 'Ürün A', price_try: 100 },
      { key: 'id:2', name: 'Ürün B', price_try: 100 },
    ];
    const curr = [
      { key: 'id:1', name: 'Ürün A', price_try: 110 }, // +10% valid
      { key: 'id:2', name: 'Ürün B', price_try: 900 }, // 9x scraper glitch -> excluded
    ];
    const filtered = computeJevonsElementaryIndex(prev, curr);
    expect(filtered.matched_count).toBe(1);
    expect(filtered.excluded_outliers).toBe(1);
    expect(filtered.relative).toBeCloseTo(1.1, 5);
    expect(filtered.pct_change).toBeCloseTo(10, 2);

    const empty = computeJevonsElementaryIndex(prev, [{ key: 'id:99', name: 'Başka', price_try: 50 }]);
    expect(empty.matched_count).toBe(0);
    expect(empty.relative).toBeNull();
    expect(empty.pct_change).toBeNull();
  });

  it('builds in-stock multi-SKU elementary baskets with median and geometric mean stats', () => {
    const products = [
      { id: '1', name: 'Anadolu Mutfağı Yeşil Mercimek 1 kg', price_try: 60, in_stock: true },
      { id: '2', name: 'Anadolu Mutfağı Sarı Mercimek 1 kg', price_try: 90, in_stock: true },
      { id: '3', name: 'Anadolu Mutfağı Kırmızı Mercimek 1 kg', price_try: 50, in_stock: false },
      { id: '4', name: 'Evin Ayçiçek Yağı 1 L', price_try: 100, in_stock: true },
    ];
    const baskets = buildElementaryBaskets(products, [
      { basketId: 'mercimek_1kg', re: /mercimek.*1\s*kg/i },
      { basketId: 'aycicek_1l', re: /ayçiçek.*1\s*l/i },
    ]);

    expect(baskets.mercimek_1kg.sample_count).toBe(2); // out-of-stock excluded
    expect(baskets.mercimek_1kg.median_try).toBe(75);
    expect(baskets.mercimek_1kg.geom_mean_try).toBeCloseTo(Math.sqrt(60 * 90), 2);
    expect(baskets.mercimek_1kg.items).toHaveLength(2);
    expect(baskets.aycicek_1l.sample_count).toBe(1);
    expect(baskets.aycicek_1l.median_try).toBe(100);
  });

  it('guards against volume/weight regex collisions, Turkish uppercase İ, footer links, and price truncation bias', () => {
    // 1. OfisGross <main>...</main> slicing + Turkish ALL-CAPS AKRİLİK BOYA inside <main> and <footer>
    const trickyHtml = `
      <html>
        <main>
          <a href="/urun/artdeco-akrilik" title="ARTDECO 140 ML AKRİLİK BOYA"><span>65,00 TL</span></a>
          <a href="/urun/gipta-defter" title="GIPTA 5498 THEBOOK SP. SERT KP.DF. A4 100YP.ÇİZGİLİ"><span>350,00 TL</span></a>
        </main>
        <footer>
          <a href="/urun/footer-promo" title="NAVİGATOR A4 80 GR 500LU PK"><span>99,00 TL</span></a>
        </footer>
      </html>
    `;
    const ofisProducts = extractOfisgrossCategoryProducts(trickyHtml, 'https://www.ofisgross.com.tr/kategori/defter');
    expect(ofisProducts).toHaveLength(1);
    expect(ofisProducts[0].name).toContain('GIPTA');

    // 2. Real OFISGROSS_ELEMENTARY_BASKETS matches DF. abbreviation & excludes ALL-CAPS 50'Lİ pen pack
    const ofisBaskets = buildElementaryBaskets(
      [
        { name: 'GIPTA 5498 THEBOOK SP. SERT KP.DF. A4 100YP.ÇİZGİLİ', price_try: 350, url: 'https://www.ofisgross.com.tr/urun/gipta-5498' },
        { name: "PENTONİC TÜKENMEZ KALEM SİYAH 0.7 MM 50'Lİ PAKET", price_try: 900, url: 'https://www.ofisgross.com.tr/urun/pentonic-50li' },
        { name: 'PENTONİC TÜKENMEZ KALEM SİYAH 0.7 MM', price_try: 30, url: 'https://www.ofisgross.com.tr/urun/pentonic-tek' },
      ],
      OFISGROSS_ELEMENTARY_BASKETS
    );
    expect(ofisBaskets.defter_a4.sample_count).toBe(1);
    expect(ofisBaskets.tukenmez_kalem.sample_count).toBe(1);
    expect(ofisBaskets.tukenmez_kalem.median_try).toBe(30);

    // 3. Real SOK_TRACKED_SPECS & SOK_ELEMENTARY_BASKETS reject 0.5 L / 1.5 L / 1500 g / Yumurtalı Erişte traps
    const norm = (s: string) => s.toLocaleLowerCase('tr-TR');
    const specById = new Map(SOK_TRACKED_SPECS.map((s: any) => [s.itemId, s]));
    expect(specById.get('sok_su_5l').re.test(norm('Saka Su 0.5 L'))).toBe(false);
    expect(specById.get('sok_su_5l').re.test(norm('Saka Su 1.5 L'))).toBe(false);
    expect(specById.get('sok_su_5l').re.test(norm('Saka Su 5 L'))).toBe(true);
    expect(specById.get('sok_evin_aycicek_5l').re.test(norm('Evin Ayçiçek Yağı 1.5 L'))).toBe(false);
    expect(specById.get('sok_evin_aycicek_5l').re.test(norm('Evin Ayçiçek Yağı 5 L'))).toBe(true);
    expect(specById.get('sok_mis_beyaz_peynir_500g').re.test(norm('Mis Tam Yağlı Beyaz Peynir 1500 g'))).toBe(false);
    expect(specById.get('sok_elidor_sampuan_400ml').re.test(norm('ELİDOR ANINDA ONARICI ŞAMPUAN 400 ML'))).toBe(true);

    const sokBaskets = buildElementaryBaskets(
      [
        { id: '1', name: 'Piyale Yumurtalı Erişte 150 g', price_try: 30, in_stock: true },
        { id: '2', name: "Anadolu Çiftliği Yumurta 15'li L", price_try: 90, in_stock: true },
        { id: '3', name: "Anadolu Çiftliği Yumurta 30'lu M", price_try: 165, in_stock: true },
        { id: '4', name: 'Mis Tam Yağlı Beyaz Peynir 1500 g', price_try: 310, in_stock: true },
        { id: '5', name: 'Mis Tam Yağlı Beyaz Peynir 500 g', price_try: 112, in_stock: true },
      ],
      SOK_ELEMENTARY_BASKETS
    );
    expect(sokBaskets.yumurta_15.sample_count).toBe(1);
    expect(sokBaskets.yumurta_30.sample_count).toBe(1);
    expect(sokBaskets.beyaz_peynir_500g.sample_count).toBe(1);
    expect(sokBaskets.beyaz_peynir_500g.median_try).toBe(112);

    // 4. Deterministic key-sorted slicing (no upward price truncation bias when > maxItemsPerBasket)
    const many = [
      { id: 'a', name: 'Mercimek 1 kg A', price_try: 200, in_stock: true },
      { id: 'b', name: 'Mercimek 1 kg B', price_try: 50, in_stock: true },
      { id: 'c', name: 'Mercimek 1 kg C', price_try: 60, in_stock: true },
    ];
    const sliced = buildElementaryBaskets(many, [{ basketId: 'm', re: /mercimek/i }], { maxItemsPerBasket: 2 });
    expect(sliced.m.items.map((x: { key: string }) => x.key)).toEqual(['id:a', 'id:b']);
  });
});
