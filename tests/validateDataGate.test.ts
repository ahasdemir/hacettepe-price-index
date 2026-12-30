import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import { archiveRuns } from '../scripts/collect_prices.mjs';
import {
  mergeQuarantineAnomalies,
  SNAPSHOT_MAPPINGS,
} from '../scripts/sync_snapshots_to_prices.mjs';
import {
  MAX_PRICE_TRY,
  SURVEY_GROUPS,
  validatePrices,
  validateQuarantineAnomalies,
  validateSnapshotArchive,
  validateSnapshotArchiveDir,
  validateSnapshotMappingReferences,
  validateSurveyResponse,
  validateSurveyResponsesDir,
  validateSurveyWeights,
  validateWebTufeAndWeights,
} from '../scripts/validate_data.mjs';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');

const FIXED_NOW = new Date('2026-12-26T12:00:00Z');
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

async function loadRepoJson<T = any>(relPath: string): Promise<T> {
  const raw = await readFile(resolve(REPO_ROOT, relPath), 'utf8');
  return JSON.parse(raw) as T;
}

function makeMinimalValidPrices(extraCategories: Record<string, unknown> = {}) {
  const osymItems = Array.from({ length: 6 }, (_, idx) => ({
    id: `osym_exam_${idx + 1}`,
    name: `ÖSYM Sınavı ${idx + 1}`,
    observations: [
      { date: '2026-01-15', price: 500, confidence: 'verified' },
    ],
  }));

  return {
    categories: {
      osym_sinav_ucretleri: {
        label: 'ÖSYM Sınav Ücretleri',
        items: osymItems,
      },
      ...extraCategories,
    },
  };
}

function makeCanonicalWeights(): Record<string, number> {
  return {
    gida: 20,
    ulastirma: 10,
    barinma: 30,
    yemekhane_kafe: 15,
    giyim: 8,
    spor_kultur: 5,
    iletisim: 4,
    alkol_tutun: 4,
    egitim: 4,
  };
}

function makeCanonicalUncertainty(
  overrides: Record<string, Record<string, unknown>> = {}
): Record<string, Record<string, unknown>> {
  const weights = makeCanonicalWeights();
  const out: Record<string, Record<string, unknown>> = {};
  for (const key of SURVEY_GROUPS) {
    const mean = weights[key];
    out[key] = {
      mean,
      median: mean,
      std_dev: 2.5,
      se: 0.5,
      ci95_margin: 0.98,
      ci95_low: Math.max(0, Number((mean - 0.98).toFixed(2))),
      ci95_high: Math.min(100, Number((mean + 0.98).toFixed(2))),
      ...(overrides[key] ?? {}),
    };
  }
  return out;
}

function makeValidSurveyResponse(overrides: Record<string, unknown> = {}) {
  return {
    schema_version: 1,
    id: '20ab0e62-8112-434a-9910-b3a6a645ef47',
    submitted_at: '2026-12-21T09:00:00Z',
    total_try: 18500,
    shares: makeCanonicalWeights(),
    demographics: {
      campus: 'beytepe',
      housing: 'ev_kira',
      degree: 'lisans',
      grade: '3',
    },
    ...overrides,
  };
}

describe('Issue #24 Gate 1: snake_case price_min/price_max & camelCase rejection', () => {
  it('validates all 80 existing range observations in live data/prices.json cleanly', async () => {
    const prices = await loadRepoJson('data/prices.json');
    let rangeCount = 0;
    for (const cat of Object.values(prices.categories) as any[]) {
      if (!Array.isArray(cat?.items)) continue;
      for (const item of cat.items) {
        for (const obs of item.observations) {
          if (obs.price_min !== undefined || obs.price_max !== undefined) {
            rangeCount += 1;
          }
        }
      }
    }
    expect(rangeCount).toBeGreaterThanOrEqual(80);
    expect(() => validatePrices(prices)).not.toThrow();
  });

  it('accepts valid snake_case price_min <= price <= price_max', () => {
    const doc = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'range_ok',
            name: 'Aralık Test Kalemi',
            observations: [
              {
                date: '2026-06-01',
                price: 150,
                price_min: 120,
                price_max: 180,
                confidence: 'verified',
              },
              {
                date: '2026-07-01',
                price: 200,
                price_min: 200,
                price_max: 200,
                confidence: 'verified',
              },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(doc, { now: FIXED_NOW })).not.toThrow();
  });

  it('rejects Issue #24 reproducer { price: 100, price_min: 99999, price_max: -50 }', () => {
    const doc = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'range_repro',
            name: 'Bozuk Aralık',
            observations: [
              {
                date: '2026-06-01',
                price: 100,
                price_min: 99999,
                price_max: -50,
                confidence: 'verified',
              },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(doc, { now: FIXED_NOW })).toThrow(/price_min/i);
  });

  it('rejects price_min <= 0, price_max <= 0, price_min > price, price > price_max, and non-finite bounds', () => {
    const badCases = [
      { price: 100, price_min: 0, price_max: 120 },
      { price: 100, price_min: -5, price_max: 120 },
      { price: 100, price_min: 80, price_max: -10 },
      { price: 100, price_min: 110, price_max: 150 }, // price < price_min
      { price: 160, price_min: 80, price_max: 150 }, // price > price_max
      { price: 100, price_min: Number.NaN, price_max: 150 },
      { price: 100, price_min: 80, price_max: Number.POSITIVE_INFINITY },
      { price: 100, price_min: 80, price_max: MAX_PRICE_TRY + 1 },
    ];

    for (const obsPatch of badCases) {
      const doc = makeMinimalValidPrices({
        test_cat: {
          label: 'Test',
          items: [
            {
              id: 'bad_range',
              name: 'Aralık Hatası',
              observations: [
                { date: '2026-06-01', ...obsPatch, confidence: 'verified' },
              ],
            },
          ],
        },
      });
      expect(() => validatePrices(doc, { now: FIXED_NOW })).toThrow(/price_min|price_max/i);
    }
  });

  it('explicitly rejects stray camelCase priceMin and priceMax keys', () => {
    for (const badObs of [
      { date: '2026-06-01', price: 100, priceMin: 80, confidence: 'verified' },
      { date: '2026-06-01', price: 100, priceMax: 120, confidence: 'verified' },
      { date: '2026-06-01', price: 100, priceMin: undefined, confidence: 'verified' },
    ]) {
      const doc = makeMinimalValidPrices({
        test_cat: {
          label: 'Test',
          items: [
            {
              id: 'camel_case_drift',
              name: 'CamelCase Test',
              observations: [badObs],
            },
          ],
        },
      });
      expect(() => validatePrices(doc, { now: FIXED_NOW })).toThrow(/priceMin\/priceMax/i);
    }
  });
});

describe('Issue #24 Gate 2: Category items, item.name, future dates & outlier protections', () => {
  it('rejects categories with non-array or missing items instead of silently continuing', () => {
    for (const badCat of [
      { label: 'Null Items', items: null },
      { label: 'Object Items', items: {} },
      { label: 'Missing Items' },
      null,
    ]) {
      const doc = makeMinimalValidPrices({
        corrupt_category: badCat,
      });
      expect(() => validatePrices(doc, { now: FIXED_NOW })).toThrow(/corrupt_category/i);
    }
  });

  it('validates tariff_ref reference categories and rejects dangling tariff_ref or empty dorms', () => {
    const validRefDoc = makeMinimalValidPrices({
      ref_cat: {
        label: 'KYK Referans',
        dorms: [{ name: 'Test Yurdu' }],
        tariff_ref: 'osym_exam_1',
      },
    });
    expect(() => validatePrices(validRefDoc, { now: FIXED_NOW })).not.toThrow();

    const danglingRefDoc = makeMinimalValidPrices({
      ref_cat: {
        label: 'KYK Referans',
        tariff_ref: 'nonexistent_item_id',
      },
    });
    expect(() => validatePrices(danglingRefDoc, { now: FIXED_NOW })).toThrow(/tariff_ref/i);

    const emptyDormsDoc = makeMinimalValidPrices({
      ref_cat: {
        label: 'KYK Referans',
        dorms: [],
        tariff_ref: 'osym_exam_1',
      },
    });
    expect(() => validatePrices(emptyDormsDoc, { now: FIXED_NOW })).toThrow(/dorms/i);
  });

  it('rejects missing, empty, whitespace-only, or non-string item.name', () => {
    for (const badName of [undefined, null, '', '   ', 12345]) {
      const doc = makeMinimalValidPrices({
        test_cat: {
          label: 'Test',
          items: [
            {
              id: 'nameless_item',
              name: badName,
              observations: [
                { date: '2026-06-01', price: 100, confidence: 'verified' },
              ],
            },
          ],
        },
      });
      expect(() => validatePrices(doc, { now: FIXED_NOW })).toThrow(/item\.name/i);
    }
  });

  it('allows today and today+1d (UTC timezone grace) but rejects future dates (> today+1d)', () => {
    const okDoc = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'date_boundary_ok',
            name: 'Tarih Sınır Testi',
            observations: [
              { date: '2026-12-26', price: 100, confidence: 'verified' },
              { date: '2026-12-27', price: 105, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(okDoc, { now: FIXED_NOW })).not.toThrow();

    const futureDoc = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'future_obs',
            name: 'İleri Tarih Testi',
            observations: [
              { date: '2026-12-28', price: 100, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(futureDoc, { now: FIXED_NOW })).toThrow(/ileri tarihli/i);
  });

  it('rejects prices above MAX_PRICE_TRY (1,000,000) and allows boundary 1,000,000', () => {
    const boundaryOk = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'price_ceiling_ok',
            name: 'Üst Sınır Testi',
            observations: [
              { date: '2026-06-01', price: MAX_PRICE_TRY, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(boundaryOk, { now: FIXED_NOW })).not.toThrow();

    const tooHigh = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'price_ceiling_fail',
            name: 'Aşırı Yüksek Fiyat',
            observations: [
              { date: '2026-06-01', price: MAX_PRICE_TRY + 1, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(tooHigh, { now: FIXED_NOW })).toThrow(/aşırı yüksek fiyat/i);
  });

  it('rejects extreme single-step typo spikes (>10x) and drops (<0.1x) while allowing legitimate multi-year gaps', () => {
    // Obvious typo spike: 150 -> 15000 (100x) over 1 month
    const typoSpike = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'typo_spike',
            name: 'Yazım Hatası Sıçraması',
            observations: [
              { date: '2026-05-01', price: 150, confidence: 'verified' },
              { date: '2026-06-01', price: 15000, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(typoSpike, { now: FIXED_NOW })).toThrow(/aşırı tek-adım/i);

    // Extreme single-step drop: 150 -> 10 (0.067x < 0.1x) over 1 month
    const typoDrop = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'typo_drop',
            name: 'Yazım Hatası Düşüşü',
            observations: [
              { date: '2026-05-01', price: 150, confidence: 'verified' },
              { date: '2026-06-01', price: 10, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(typoDrop, { now: FIXED_NOW })).toThrow(/aşırı tek-adım/i);

    // Legitimate multi-year interval: 100 -> 1200 (12x) over 2 years (allowed up to 20x)
    const longGapLegit = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'long_gap_ok',
            name: 'İki Yıllık Sıçrama',
            observations: [
              { date: '2024-06-01', price: 100, confidence: 'verified' },
              { date: '2026-06-01', price: 1200, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(longGapLegit, { now: FIXED_NOW })).not.toThrow();

    // Even over a 10-year gap, a 100x typo exceeds MAX_LONG_GAP_STEP_RATIO (50x)
    const longGapExtremeTypo = makeMinimalValidPrices({
      test_cat: {
        label: 'Test',
        items: [
          {
            id: 'long_gap_typo',
            name: 'On Yıllık Aşırı Sıçrama',
            observations: [
              { date: '2016-06-01', price: 100, confidence: 'verified' },
              { date: '2026-06-01', price: 10000, confidence: 'verified' },
            ],
          },
        ],
      },
    });
    expect(() => validatePrices(longGapExtremeTypo, { now: FIXED_NOW })).toThrow(/aşırı tek-adım/i);
  });
});

describe('Issue #24 Gate 3: Survey weights, preliminary_weights, uncertainty & raw responses', () => {
  it('validates live data/survey/weights.json and live data/survey/responses/ cleanly', async () => {
    const survey = await loadRepoJson('data/survey/weights.json');
    expect(() => validateSurveyWeights(survey)).not.toThrow();

    const dirStats = await validateSurveyResponsesDir(
      resolve(REPO_ROOT, 'data/survey/responses')
    );
    expect(dirStats.fileCount).toBeGreaterThanOrEqual(7);
    expect(dirStats.uniqueIds).toBe(dirStats.fileCount);
  });

  it('enforces exact canonical SURVEY_GROUPS keys on active weights', () => {
    const missingKeyWeights = makeCanonicalWeights();
    delete missingKeyWeights.egitim;
    missingKeyWeights.gida += 4; // sum still 100

    expect(() =>
      validateSurveyWeights({
        schema_version: 1,
        status: 'active',
        response_count: 60,
        min_responses: 50,
        weights: missingKeyWeights,
        uncertainty: makeCanonicalUncertainty(),
      })
    ).toThrow(/eksik kanonik anahtar/i);

    const unknownKeyWeights = {
      ...makeCanonicalWeights(),
      bilinmeyen_grup: 0,
    };
    expect(() =>
      validateSurveyWeights({
        schema_version: 1,
        status: 'active',
        response_count: 60,
        min_responses: 50,
        weights: unknownKeyWeights,
        uncertainty: makeCanonicalUncertainty(),
      })
    ).toThrow(/bilinmeyen anahtar/i);
  });

  it('validates preliminary_weights (rejects Issue #24 garbage_key reproducer, bad sum, missing key)', () => {
    const validCollecting = {
      schema_version: 1,
      status: 'collecting',
      response_count: 7,
      min_responses: 50,
      weights: null,
      preliminary_weights: makeCanonicalWeights(),
      uncertainty: makeCanonicalUncertainty(),
    };
    expect(() => validateSurveyWeights(validCollecting)).not.toThrow();

    // Exact Issue #24 reproducer
    expect(() =>
      validateSurveyWeights({
        ...validCollecting,
        preliminary_weights: { garbage_key: -999, foo: 5000 },
      })
    ).toThrow(/preliminary_weights/i);

    // Bad sum (105.00)
    const badSum = makeCanonicalWeights();
    badSum.gida += 5;
    expect(() =>
      validateSurveyWeights({
        ...validCollecting,
        preliminary_weights: badSum,
      })
    ).toThrow(/100\.00/);
  });

  it('validates uncertainty bounds (canonical keys, CI95 ordering, non-negative std_dev/sd/se, valid median)', () => {
    const baseSurvey = {
      schema_version: 1,
      status: 'collecting',
      response_count: 7,
      min_responses: 50,
      weights: null,
      preliminary_weights: makeCanonicalWeights(),
      uncertainty: makeCanonicalUncertainty(),
    };

    // Accepts `sd` alias in place of `std_dev`
    const sdAliasUncertainty = makeCanonicalUncertainty();
    for (const key of SURVEY_GROUPS) {
      sdAliasUncertainty[key].sd = sdAliasUncertainty[key].std_dev;
      delete sdAliasUncertainty[key].std_dev;
    }
    expect(() =>
      validateSurveyWeights({ ...baseSurvey, uncertainty: sdAliasUncertainty })
    ).not.toThrow();

    // Missing canonical key in uncertainty
    const missingUnc = makeCanonicalUncertainty();
    delete missingUnc.egitim;
    expect(() =>
      validateSurveyWeights({ ...baseSurvey, uncertainty: missingUnc })
    ).toThrow(/eksik kanonik anahtar/i);

    // ci95_low > mean
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { ci95_low: 25, mean: 20, ci95_high: 30 } }),
      })
    ).toThrow(/CI95/i);

    // mean > ci95_high
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { ci95_low: 10, mean: 20, ci95_high: 15 } }),
      })
    ).toThrow(/CI95/i);

    // ci95_low < 0 or ci95_high > 100
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { ci95_low: -1 } }),
      })
    ).toThrow(/CI95/i);
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { ci95_high: 105 } }),
      })
    ).toThrow(/CI95/i);

    // Negative std_dev, negative se, invalid median
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { std_dev: -0.5 } }),
      })
    ).toThrow(/std_dev/i);
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { se: -0.1 } }),
      })
    ).toThrow(/se=/i);
    expect(() =>
      validateSurveyWeights({
        ...baseSurvey,
        uncertainty: makeCanonicalUncertainty({ gida: { median: 120 } }),
      })
    ).toThrow(/median/i);
  });

  it('validates individual raw survey responses and rejects PII, bad total_try, bad shares, and low active groups', () => {
    expect(() => validateSurveyResponse(makeValidSurveyResponse())).not.toThrow();
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ demographics: undefined }))
    ).not.toThrow();

    // Unexpected / PII top-level fields
    for (const piiPatch of [
      { ip: '193.140.216.10' },
      { email: 'ogrenci@hacettepe.edu.tr' },
      { name: 'Ahmet Yılmaz' },
      { student_id: '22001234' },
      { user_agent: 'Mozilla/5.0' },
    ]) {
      expect(() =>
        validateSurveyResponse(makeValidSurveyResponse(piiPatch))
      ).toThrow(/PII/i);
    }

    // Unexpected / PII field inside demographics
    expect(() =>
      validateSurveyResponse(
        makeValidSurveyResponse({
          demographics: { campus: 'beytepe', phone: '05551234567' },
        })
      )
    ).toThrow(/PII/i);

    // Invalid demographics enum value
    expect(() =>
      validateSurveyResponse(
        makeValidSurveyResponse({
          demographics: { campus: 'unknown_campus' },
        })
      )
    ).toThrow(/demographics\.campus/i);

    // Privacy-minimized response omitting total_try (Issue #4) with 1-decimal shares is accepted
    const privacyMinimized = makeValidSurveyResponse({
      shares: {
        gida: 25.4,
        ulastirma: 12.6,
        barinma: 35.0,
        yemekhane_kafe: 14.5,
        giyim: 5.5,
        spor_kultur: 2.0,
        iletisim: 2.0,
        alkol_tutun: 1.0,
        egitim: 2.0,
      },
    });
    delete (privacyMinimized as Record<string, unknown>).total_try;
    expect(() => validateSurveyResponse(privacyMinimized)).not.toThrow();

    // total_try out of [500, 250_000] or non-numeric when present on legacy responses
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ total_try: 499 }))
    ).toThrow(/total_try/i);
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ total_try: 250_001 }))
    ).toThrow(/total_try/i);
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ total_try: "15000" }))
    ).toThrow(/total_try/i);

    // Share sum out of tolerance (100 ± 0.5)
    const badShares = makeCanonicalWeights();
    badShares.gida += 2;
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ shares: badShares }))
    ).toThrow(/100\.00/);

    // Missing canonical share key
    const missingShare = makeCanonicalWeights();
    delete missingShare.egitim;
    missingShare.gida += 4;
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ shares: missingShare }))
    ).toThrow(/eksik kanonik anahtar/i);

    // Fewer than 3 active groups
    const twoActiveShares: Record<string, number> = {};
    for (const k of SURVEY_GROUPS) twoActiveShares[k] = 0;
    twoActiveShares.gida = 60;
    twoActiveShares.barinma = 40;
    expect(() =>
      validateSurveyResponse(makeValidSurveyResponse({ shares: twoActiveShares }))
    ).toThrow(/en az 3/i);
  });

  it('validates survey responses directories (missing dir, nested files, corrupt JSON, duplicate IDs)', async () => {
    // Missing directory returns 0 without throwing
    const missingDirStats = await validateSurveyResponsesDir(
      join(tmpdir(), `nonexistent-hpi-survey-${Date.now()}`)
    );
    expect(missingDirStats).toEqual({ fileCount: 0, uniqueIds: 0 });

    // Valid nested directory with .gitkeep
    const dir = await makeTempDir('hpi-survey-resp-ok-');
    await mkdir(join(dir, '2026-12'), { recursive: true });
    await writeFile(join(dir, '.gitkeep'), '', 'utf8');
    await writeFile(
      join(dir, '2026-12', 'r1.json'),
      JSON.stringify(makeValidSurveyResponse({ id: 'resp-1' })),
      'utf8'
    );
    await writeFile(
      join(dir, '2026-12', 'r2.json'),
      JSON.stringify(makeValidSurveyResponse({ id: 'resp-2' })),
      'utf8'
    );
    const okStats = await validateSurveyResponsesDir(dir);
    expect(okStats).toEqual({ fileCount: 2, uniqueIds: 2 });

    // Duplicate ID across files must throw
    await writeFile(
      join(dir, '2026-12', 'r2-dup.json'),
      JSON.stringify(makeValidSurveyResponse({ id: 'resp-2' })),
      'utf8'
    );
    await expect(validateSurveyResponsesDir(dir)).rejects.toThrow(/yinelenen yanıt id/i);

    // Corrupt JSON file must throw
    const corruptDir = await makeTempDir('hpi-survey-resp-bad-');
    await writeFile(join(corruptDir, 'broken.json'), '{ bad json', 'utf8');
    await expect(validateSurveyResponsesDir(corruptDir)).rejects.toThrow(/bozuk JSON/i);
  });
});

describe('Issue #24 Gate 4: comms subgroups, quarantine store, snapshot archive & SNAPSHOT_MAPPINGS integrity', () => {
  it('validates webtufe_comms_subgroups_* (latest, legacy dec_2026, monthly, and dynamic period keys)', async () => {
    const webtufe = await loadRepoJson('data/webtufe_and_weights.json');
    expect(() => validateWebTufeAndWeights(webtufe)).not.toThrow();

    // Missing all comms subgroup keys must fail
    const missingComms = structuredClone(webtufe);
    for (const k of Object.keys(missingComms)) {
      if (k.startsWith('webtufe_comms_subgroups_')) delete missingComms[k];
    }
    expect(() => validateWebTufeAndWeights(missingComms)).toThrow(/webtufe_comms_subgroups/i);

    // Corrupted legacy webtufe_comms_subgroups_dec_2026 must fail even when *_latest is intact
    const brokenDecComms = structuredClone(webtufe);
    brokenDecComms.webtufe_comms_subgroups_dec_2026[0].mom = 999;
    expect(() => validateWebTufeAndWeights(brokenDecComms)).toThrow(/comms.*dec_2026/i);

    // Corrupted monthly comms history (unsorted periods) must fail
    const brokenMonthlyComms = structuredClone(webtufe);
    brokenMonthlyComms.webtufe_comms_subgroups_monthly_latest[0].monthly.reverse();
    expect(() => validateWebTufeAndWeights(brokenMonthlyComms)).toThrow(/unsorted comms/i);

    // Dynamically named future period key (e.g. webtufe_comms_subgroups_jan_2027) is automatically validated
    const dynamicKeyBroken = structuredClone(webtufe);
    dynamicKeyBroken.webtufe_comms_subgroups_jan_2027 = [
      { name: 'Mobil', weight: -5, mom: 1, yoy: 20 },
      { name: 'Sabit', weight: 1, mom: 1, yoy: 20 },
      { name: 'Cihaz', weight: 1, mom: 1, yoy: 20 },
    ];
    expect(() => validateWebTufeAndWeights(dynamicKeyBroken)).toThrow(/jan_2027/i);
  });

  it('validates quarantine_anomalies.json schema (valid store & negative cases)', () => {
    const merged = mergeQuarantineAnomalies(
      { anomalies: [] },
      [
        {
          date: '2026-12-26',
          itemId: 'parlar_cati_acik_bufe_yemek',
          prevPrice: 60,
          nextPrice: 200,
          ratio: 3.3333,
          kind: 'single_step_ratio',
          source: 'Çatı Açık Büfe',
          reason: 'Single-step jump ratio 3.33x outside [0.4x, 2.5x]',
        },
      ],
      '2026-12-26T07:00:00.000Z'
    );

    const stats = validateQuarantineAnomalies(merged.updatedStore);
    expect(stats).toEqual({ anomalyCount: 1, pendingCount: 1 });

    // Empty anomalies store is valid
    expect(
      validateQuarantineAnomalies({
        schema_version: 1,
        last_updated_utc: null,
        anomalies: [],
      })
    ).toEqual({ anomalyCount: 0, pendingCount: 0 });

    // Reject invalid status
    const badStatus = structuredClone(merged.updatedStore);
    badStatus.anomalies[0].status = 'silently_ignored';
    expect(() => validateQuarantineAnomalies(badStatus)).toThrow(/status/i);

    // Reject invalid kind
    const badKind = structuredClone(merged.updatedStore);
    badKind.anomalies[0].kind = 'magic_glitch';
    expect(() => validateQuarantineAnomalies(badKind)).toThrow(/kind/i);

    // Reject non-positive nextPrice
    const badPrice = structuredClone(merged.updatedStore);
    badPrice.anomalies[0].nextPrice = -10;
    expect(() => validateQuarantineAnomalies(badPrice)).toThrow(/nextPrice/i);

    // Reject invalid date
    const badDate = structuredClone(merged.updatedStore);
    badDate.anomalies[0].date = '2026-13-40';
    expect(() => validateQuarantineAnomalies(badDate)).toThrow(/tarih/i);
  });

  it('validates snapshot_archive/*.json files (including archiveRuns output) and rejects malformed archives', async () => {
    // Missing archive dir is allowed
    const emptyStats = await validateSnapshotArchiveDir(
      join(tmpdir(), `nonexistent-hpi-archive-${Date.now()}`)
    );
    expect(emptyStats).toEqual({ fileCount: 0, runCount: 0 });

    // Real archiveRuns output passes validateSnapshotArchiveDir
    const dir = await makeTempDir('hpi-archive-valid-');
    await archiveRuns(join(dir, 'automated_snapshots.json'), [
      { date: '2026-11-15', sources: {} },
      { date: '2026-11-20', sources: {} },
      { date: '2026-12-01', sources: {} },
    ]);
    const stats = await validateSnapshotArchiveDir(join(dir, 'snapshot_archive'));
    expect(stats).toEqual({ fileCount: 2, runCount: 3 });

    // Misnamed archive file must fail
    const badNameDir = await makeTempDir('hpi-archive-badname-');
    await writeFile(join(badNameDir, 'legacy-dump.json'), '{}', 'utf8');
    await expect(validateSnapshotArchiveDir(badNameDir)).rejects.toThrow(/YYYY-MM\.json/i);

    // Run date outside archive period must fail
    expect(() =>
      validateSnapshotArchive(
        {
          schema_version: 1,
          period: '2026-11',
          last_updated_utc: '2026-12-01T00:00:00Z',
          runs: [{ date: '2026-12-01', sources: {} }],
        },
        { expectedPeriod: '2026-11' }
      )
    ).toThrow(/arşiv dönemi/i);

    // Filename period mismatch must fail
    expect(() =>
      validateSnapshotArchive(
        {
          schema_version: 1,
          period: '2026-10',
          last_updated_utc: '2026-12-01T00:00:00Z',
          runs: [{ date: '2026-10-15', sources: {} }],
        },
        { expectedPeriod: '2026-11' }
      )
    ).toThrow(/uyuşmuyor/i);
  });

  it('cross-checks all SNAPSHOT_MAPPINGS targets against live data/prices.json and rejects missing/misplaced targets', async () => {
    const prices = await loadRepoJson('data/prices.json');
    const res = validateSnapshotMappingReferences(prices, SNAPSHOT_MAPPINGS);
    expect(res.checkedCount).toBe(SNAPSHOT_MAPPINGS.length);
    expect(res.checkedCount).toBeGreaterThanOrEqual(40);

    // Removing a mapped item from prices.json must fail
    const missingItemPrices = structuredClone(prices);
    missingItemPrices.categories.kampus_yeme_icme.items =
      missingItemPrices.categories.kampus_yeme_icme.items.filter(
        (i: { id: string }) => i.id !== 'parlar_cati_acik_bufe_yemek'
      );
    expect(() =>
      validateSnapshotMappingReferences(missingItemPrices, SNAPSHOT_MAPPINGS)
    ).toThrow(/parlar_cati_acik_bufe_yemek/);

    // Custom mapping referencing wrong categoryKey must fail
    expect(() =>
      validateSnapshotMappingReferences(prices, [
        { categoryKey: 'sok_market', itemId: 'parlar_cati_acik_bufe_yemek' },
      ])
    ).toThrow(/sok_market\.parlar_cati_acik_bufe_yemek/);
  });

  it('passes CLI smoke run `node scripts/validate_data.mjs` on live repository data', async () => {
    const { stdout } = await execFileAsync(process.execPath, [
      resolve(REPO_ROOT, 'scripts/validate_data.mjs'),
    ]);
    expect(stdout).toContain('[validate_data] OK');
    expect(stdout).toContain('survey_responses=');
    expect(stdout).toContain(`mappings=${SNAPSHOT_MAPPINGS.length}`);
  });
});
