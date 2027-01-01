import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  collectJsonFiles,
  computeGroupStats,
  computeMedian,
  readExistingConfig,
  validateResponse,
} from '../scripts/aggregate_survey_weights.mjs';
import {
  SNAPSHOT_STALE_DAYS,
  validatePrices,
  validateSnapshots,
  validateSurveyWeights,
  validateWebTufeAndWeights,
} from '../scripts/validate_data.mjs';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');
const AGGREGATOR_SCRIPT = resolve(REPO_ROOT, 'scripts/aggregate_survey_weights.mjs');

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

function makeValidShares(overrides: Record<string, number> = {}) {
  return {
    gida: 25,
    ulastirma: 10,
    barinma: 30,
    yemekhane_kafe: 15,
    giyim: 8,
    spor_kultur: 3,
    iletisim: 4,
    alkol_tutun: 2,
    egitim: 3,
    ...overrides,
  };
}

function makeValidSurveyResponse(
  id: string,
  overrides: Record<string, unknown> = {},
  shareOverrides: Record<string, number> = {}
) {
  return {
    id,
    submitted_at: '2026-12-20T10:00:00Z',
    total_try: 15_000,
    shares: makeValidShares(shareOverrides),
    ...overrides,
  };
}

describe('aggregate_survey_weights.mjs — helpers & edge cases', () => {
  describe('validateResponse', () => {
    it('accepts valid responses, allows omitted/null total_try, trims id, and rescales shares within ±0.5 tolerance to 100', () => {
      const slightlyOff = makeValidSurveyResponse('  resp-ok  ', { total_try: null }, { gida: 25.4 }); // sum = 100.4
      const res = validateResponse(slightlyOff);
      expect(res.ok).toBe(true);
      if (!res.ok) throw new Error(res.reason);
      expect(res.id).toBe('resp-ok');
      const sum = Object.values(res.shares).reduce((a, b) => a + b, 0);
      expect(sum).toBeCloseTo(100, 8);
    });

    it('rejects all invalid root, id, total_try, shares, active group count, and share sum deviation paths', () => {
      const invalidReason = (input: unknown): string => {
        const res = validateResponse(input);
        expect(res.ok).toBe(false);
        return res.ok ? '' : res.reason;
      };

      expect(validateResponse(null).ok).toBe(false);
      expect(validateResponse([]).ok).toBe(false);
      expect(invalidReason(makeValidSurveyResponse('   '))).toMatch(/id/i);

      // total_try < 500, > 250_000, NaN, non-number
      expect(invalidReason(makeValidSurveyResponse('r1', { total_try: 499 }))).toMatch(/total_try/i);
      expect(invalidReason(makeValidSurveyResponse('r2', { total_try: 250_001 }))).toMatch(/total_try/i);
      expect(invalidReason(makeValidSurveyResponse('r3', { total_try: Number.NaN }))).toMatch(/total_try/i);
      expect(invalidReason(makeValidSurveyResponse('r4', { total_try: '10000' }))).toMatch(/total_try/i);

      // missing/invalid shares object
      expect(invalidReason(makeValidSurveyResponse('r5', { shares: null }))).toMatch(/shares/i);
      expect(invalidReason(makeValidSurveyResponse('r6', { shares: [] }))).toMatch(/shares/i);

      // invalid group value (< 0, > 100, missing/string)
      expect(invalidReason(makeValidSurveyResponse('r7', {}, { gida: -1 }))).toMatch(/Geçersiz pay/i);
      expect(invalidReason(makeValidSurveyResponse('r8', {}, { gida: 101 }))).toMatch(/Geçersiz pay/i);
      expect(
        invalidReason(makeValidSurveyResponse('r9', {}, { gida: '25' as unknown as number }))
      ).toMatch(/Geçersiz pay/i);

      // < 3 active groups (only 2 groups > 0)
      const twoGroupsOnly = makeValidSurveyResponse('r10', {}, {
        gida: 50,
        barinma: 50,
        ulastirma: 0,
        yemekhane_kafe: 0,
        giyim: 0,
        spor_kultur: 0,
        iletisim: 0,
        alkol_tutun: 0,
        egitim: 0,
      });
      expect(invalidReason(twoGroupsOnly)).toMatch(/En az 3 grup/i);

      // Share sum deviation > 0.5 (below 99.5 and above 100.5)
      expect(invalidReason(makeValidSurveyResponse('r11', {}, { gida: 24.4 }))).toMatch(/100'den sapıyor/i);
      expect(invalidReason(makeValidSurveyResponse('r12', {}, { gida: 25.6 }))).toMatch(/100'den sapıyor/i);
    });
  });

  describe('computeMedian & computeGroupStats', () => {
    it('computes exact median for empty, single, odd, and even sorted arrays', () => {
      expect(computeMedian([])).toBe(0);
      expect(computeMedian([42])).toBe(42);
      expect(computeMedian([10, 20, 90])).toBe(20);
      expect(computeMedian([10, 20, 30, 80])).toBe(25);
    });

    it('computes zero variance / zero SE for n = 1 and exact even-n median for n = 2', () => {
      const r1 = validateResponse(makeValidSurveyResponse('s1', {}, { gida: 20, barinma: 35 }));
      if (!r1.ok) throw new Error(r1.reason);
      const stats1 = computeGroupStats([r1]);
      expect(stats1.uncertainty.gida).toEqual({
        mean: 20,
        raw_mean: 20,
        median: 20,
        std_dev: 0,
        se: 0,
        ci95_margin: 0,
        ci95_low: 20,
        ci95_high: 20,
        df: 0,
        t_critical: 0,
      });

      const r2 = validateResponse(makeValidSurveyResponse('s2', {}, { gida: 30, barinma: 25 }));
      if (!r2.ok) throw new Error(r2.reason);
      const stats2 = computeGroupStats([r1, r2]);
      expect(stats2.uncertainty.gida.median).toBe(25);
      expect(stats2.uncertainty.gida.mean).toBe(25);
      expect(stats2.uncertainty.gida.se).toBeGreaterThan(0);
    });
  });

  describe('readExistingConfig', () => {
    it('returns defaults on ENOENT, inherits valid min_responses/method, falls back on invalid fields, and rejects corrupt/array JSON', async () => {
      const dir = await makeTempDir('hpi-survey-cfg-');

      const missing = await readExistingConfig(join(dir, 'nope.json'));
      expect(missing.minResponses).toBe(50);
      expect(missing.existingDoc).toBeNull();
      expect(missing.method).toMatch(/Hacettepe/);

      const validPath = join(dir, 'weights.json');
      await writeFile(
        validPath,
        JSON.stringify({ min_responses: 12, method: 'Özel yöntem açıklaması' }),
        'utf8'
      );
      const inherited = await readExistingConfig(validPath);
      expect(inherited.minResponses).toBe(12);
      expect(inherited.method).toBe('Özel yöntem açıklaması');
      expect(inherited.existingDoc).toBeTruthy();

      const badFieldsPath = join(dir, 'bad-fields.json');
      await writeFile(badFieldsPath, JSON.stringify({ min_responses: -5, method: '   ' }), 'utf8');
      const fallback = await readExistingConfig(badFieldsPath);
      expect(fallback.minResponses).toBe(50);
      expect(fallback.method).toMatch(/Hacettepe/);

      const corruptPath = join(dir, 'corrupt.json');
      await writeFile(corruptPath, '{ bad', 'utf8');
      await expect(readExistingConfig(corruptPath)).rejects.toThrow(/bozuk JSON/i);

      const arrayPath = join(dir, 'array.json');
      await writeFile(arrayPath, '[]', 'utf8');
      await expect(readExistingConfig(arrayPath)).rejects.toThrow(/geçersiz kök nesne/i);
    });
  });

  describe('CLI end-to-end branches (0 responses, n=1, even n, config inheritance & nested subdirectories)', () => {
    it('outputs response_count: 0, weights: null, uncertainty: null when there are 0 valid responses', async () => {
      const dir = await makeTempDir('hpi-survey-zero-');
      const responsesDir = join(dir, 'responses');
      const outPath = join(dir, 'weights.json');
      await mkdir(responsesDir, { recursive: true });
      // Write only an invalid response (< 500 total_try) so valid count stays 0
      await writeFile(
        join(responsesDir, 'invalid.json'),
        JSON.stringify(makeValidSurveyResponse('bad', { total_try: 100 })),
        'utf8'
      );

      await execFileAsync(process.execPath, [
        AGGREGATOR_SCRIPT,
        '--responses-dir',
        responsesDir,
        '--output',
        outPath,
      ]);

      const doc = JSON.parse(await readFile(outPath, 'utf8'));
      expect(doc).toMatchObject({
        response_count: 0,
        status: 'collecting',
        generated_at: null,
        weights: null,
        uncertainty: null,
      });
    });

    it('recursively collects nested subdirectories (skipping dotfiles), handles n=1 (se=0), even-n median, and inherits existing config', async () => {
      const dir = await makeTempDir('hpi-survey-nested-');
      const responsesDir = join(dir, 'responses');
      const nestedA = join(responsesDir, '2026', '12', 'campus-a');
      const nestedB = join(responsesDir, '2026', '12', 'campus-b');
      const hiddenDir = join(responsesDir, '.hidden-dir');
      await mkdir(nestedA, { recursive: true });
      await mkdir(nestedB, { recursive: true });
      await mkdir(hiddenDir, { recursive: true });

      const r1Path = join(nestedA, 'r1.json');
      await writeFile(
        r1Path,
        JSON.stringify(makeValidSurveyResponse('nested-1', {}, { gida: 20, barinma: 35 })),
        'utf8'
      );
      // Dotfile & file inside dotdir must be ignored
      await writeFile(
        join(nestedA, '.draft.json'),
        JSON.stringify(makeValidSurveyResponse('ignored-dotfile')),
        'utf8'
      );
      await writeFile(
        join(hiddenDir, 'ignored.json'),
        JSON.stringify(makeValidSurveyResponse('ignored-dotdir')),
        'utf8'
      );

      const collected = await collectJsonFiles(responsesDir);
      expect(collected).toEqual([r1Path]);

      // Run with n = 1 -> variance = 0, se = 0
      const outN1 = join(dir, 'weights-n1.json');
      await execFileAsync(process.execPath, [
        AGGREGATOR_SCRIPT,
        '--responses-dir',
        responsesDir,
        '--output',
        outN1,
      ]);
      const docN1 = JSON.parse(await readFile(outN1, 'utf8'));
      expect(docN1.response_count).toBe(1);
      expect(docN1.status).toBe('collecting');
      expect(docN1.uncertainty.gida.std_dev).toBe(0);
      expect(docN1.uncertainty.gida.se).toBe(0);
      expect(docN1.uncertainty.gida.ci95_margin).toBe(0);

      // Add a second response in another nested subdir & pre-seed output with min_responses: 2 + custom method
      await writeFile(
        join(nestedB, 'r2.json'),
        JSON.stringify(makeValidSurveyResponse('nested-2', {}, { gida: 32, barinma: 23 })),
        'utf8'
      );
      const outInherited = join(dir, 'weights-inherited.json');
      await writeFile(
        outInherited,
        JSON.stringify({
          schema_version: 1,
          min_responses: 2,
          method: 'Mevcut dosyadan devralınan yöntem',
          status: 'collecting',
          response_count: 0,
          weights: null,
        }),
        'utf8'
      );

      // Do NOT pass --min-responses: must inherit min_responses=2 and method from existing weights.json
      await execFileAsync(process.execPath, [
        AGGREGATOR_SCRIPT,
        '--responses-dir',
        responsesDir,
        '--output',
        outInherited,
      ]);
      const docN2 = JSON.parse(await readFile(outInherited, 'utf8'));
      expect(docN2.response_count).toBe(2);
      expect(docN2.min_responses).toBe(2);
      expect(docN2.status).toBe('active');
      expect(docN2.method).toBe('Mevcut dosyadan devralınan yöntem');
      // Even n=2 median for gida: (20 + 32) / 2 = 26
      expect(docN2.uncertainty.gida.median).toBe(26);
      expect(docN2.uncertainty.barinma.median).toBe(29);
    });
  });
});

describe('validate_data.mjs — negative validation matrix', () => {
  describe('validateSnapshots', () => {
    const makeValidSnapshotDoc = (runs: unknown[]) => ({
      schema_version: 1,
      runs,
    });

    it('rejects missing/empty runs, invalid ISO dates, unsorted dates, duplicate dates, and missing sources', () => {
      expect(() => validateSnapshots({} as never)).toThrow(/runs.*bulunamadı/i);
      expect(() => validateSnapshots(makeValidSnapshotDoc([]))).toThrow(/runs.*boş/i);

      expect(() =>
        validateSnapshots(makeValidSnapshotDoc([{ date: '2026-02-30', sources: {} }]))
      ).toThrow(/geçersiz run tarihi/i);

      // Unsorted dates
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            { date: '2026-12-20', sources: {} },
            { date: '2026-12-19', sources: {} },
          ])
        )
      ).toThrow(/sıralı olmayan veya yinelenen/i);

      // Duplicate dates
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            { date: '2026-12-20', sources: {} },
            { date: '2026-12-20', sources: {} },
          ])
        )
      ).toThrow(/sıralı olmayan veya yinelenen/i);

      // Missing / array sources
      expect(() =>
        validateSnapshots(makeValidSnapshotDoc([{ date: '2026-12-20' }]))
      ).toThrow(/sources nesnesi eksik/i);
      expect(() =>
        validateSnapshots(makeValidSnapshotDoc([{ date: '2026-12-20', sources: [] }]))
      ).toThrow(/sources nesnesi eksik/i);
    });

    it('emits staleness warning when ageDays > SNAPSHOT_STALE_DAYS via injected now, and no warning when fresh', () => {
      const doc = makeValidSnapshotDoc([{ date: '2026-12-01', sources: {} }]);

      const fresh = validateSnapshots(doc, { now: new Date('2026-12-15T12:00:00Z') }); // 14 days
      expect(fresh.ageDays).toBe(SNAPSHOT_STALE_DAYS);
      expect(fresh.warnings).toHaveLength(0);

      const stale = validateSnapshots(doc, { now: new Date('2026-12-20T00:00:00Z') }); // 19 days > 14
      expect(stale.ageDays).toBe(19);
      expect(stale.warnings).toHaveLength(1);
      expect(stale.warnings[0]).toMatch(/19 gün eski/i);
    });

    it('rejects incomplete osym_fees, missing atletik_ucretleri tariff_tables, and incomplete subgroup_monthly_series', () => {
      // osym_fees missing status
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([{ date: '2026-12-20', sources: { osym_fees: {} } }])
        )
      ).toThrow(/osym_fees status missing/i);

      // osym_fees ok but empty guides
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            {
              date: '2026-12-20',
              sources: { osym_fees: { status: 'ok', data: { guides: [], registry_item_count: 6 } } },
            },
          ])
        )
      ).toThrow(/osym_fees guides missing/i);

      // osym_fees ok but registry < 6
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            {
              date: '2026-12-20',
              sources: {
                osym_fees: {
                  status: 'ok',
                  data: { guides: [{ id: 'yks' }], verified_fee_registry: [{}, {}] },
                },
              },
            },
          ])
        )
      ).toThrow(/osym_fees registry incomplete/i);

      // atletik_ucretleri http_status=200 with empty tariff_tables
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            {
              date: '2026-12-20',
              sources: {
                hacettepe_sksdb: {
                  status: 'ok',
                  data: { pages: { atletik_ucretleri: { http_status: 200, tariff_tables: [] } } },
                },
              },
            },
          ])
        )
      ).toThrow(/atletik tariff tables missing/i);

      // subgroup_monthly_series apparel < 5
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            {
              date: '2026-12-20',
              sources: {
                webtufe: {
                  status: 'ok',
                  data: { subgroup_monthly_series: { apparel: [1, 2, 3, 4], alctob: [1, 2, 3, 4] } },
                },
              },
            },
          ])
        )
      ).toThrow(/apparel subgroup series missing/i);

      // subgroup_monthly_series alctob < 4
      expect(() =>
        validateSnapshots(
          makeValidSnapshotDoc([
            {
              date: '2026-12-20',
              sources: {
                webtufe: {
                  status: 'ok',
                  data: { subgroup_monthly_series: { apparel: [1, 2, 3, 4, 5], alctob: [1, 2, 3] } },
                },
              },
            },
          ])
        )
      ).toThrow(/alctob subgroup series missing/i);
    });
  });

  describe('validatePrices', () => {
    const makeValidPrices = (overrides: Record<string, unknown> = {}) => ({
      categories: {
        osym_sinav_ucretleri: {
          items: Array.from({ length: 6 }, (_, i) => ({
            id: `osym_${i + 1}`,
            name: `ÖSYM Sınavı ${i + 1}`,
            observations: [{ date: '2026-01-01', price: 500, confidence: 'verified' }],
          })),
        },
        ...overrides,
      },
    });

    it('rejects missing categories, duplicate item.id, unsorted/duplicate dates, priceMin > priceMax, and < 6 ÖSYM items', () => {
      expect(() => validatePrices({} as never)).toThrow(/categories.*eksik/i);

      // Duplicate item.id across categories
      const dupId = makeValidPrices({
        extra: {
          items: [
            { id: 'osym_1', name: 'Yinelenen Kalem', observations: [{ date: '2026-01-01', price: 100, confidence: 'verified' }] },
          ],
        },
      });
      expect(() => validatePrices(dupId)).toThrow(/yinelenen item\.id/i);

      // Unsorted observation dates
      const unsorted = makeValidPrices({
        extra: {
          items: [
            {
              id: 'item_unsorted',
              name: 'Sırasız Tarih Kalemi',
              observations: [
                { date: '2026-12-15', price: 50, confidence: 'verified' },
                { date: '2026-12-10', price: 45, confidence: 'verified' },
              ],
            },
          ],
        },
      });
      expect(() => validatePrices(unsorted)).toThrow(/sıralı olmayan veya yinelenen tarih/i);

      // Duplicate observation dates
      const dupDate = makeValidPrices({
        extra: {
          items: [
            {
              id: 'item_dup_date',
              name: 'Yinelenen Tarih Kalemi',
              observations: [
                { date: '2026-12-15', price: 50, confidence: 'verified' },
                { date: '2026-12-15', price: 55, confidence: 'verified' },
              ],
            },
          ],
        },
      });
      expect(() => validatePrices(dupDate)).toThrow(/sıralı olmayan veya yinelenen tarih/i);

      // priceMin > priceMax
      const badRange = makeValidPrices({
        extra: {
          items: [
            {
              id: 'item_bad_range',
              name: 'Hatalı Aralık Kalemi',
              observations: [
                { date: '2026-12-15', price: 60, priceMin: 80, priceMax: 50, confidence: 'verified' },
              ],
            },
          ],
        },
      });
      expect(() => validatePrices(badRange)).toThrow(/priceMin/i);

      // < 6 ÖSYM items
      const tooFewOsym = {
        categories: {
          osym_sinav_ucretleri: {
            items: Array.from({ length: 5 }, (_, i) => ({
              id: `osym_${i + 1}`,
              name: `ÖSYM Sınavı ${i + 1}`,
              observations: [{ date: '2026-01-01', price: 500, confidence: 'verified' }],
            })),
          },
        },
      };
      expect(() => validatePrices(tooFewOsym)).toThrow(/en az 6/i);
    });
  });

  describe('validateSurveyWeights', () => {
    const validWeights = {
      gida: 25,
      ulastirma: 10,
      barinma: 30,
      yemekhane_kafe: 15,
      giyim: 8,
      spor_kultur: 4,
      iletisim: 5,
      alkol_tutun: 0, // allowZero: true permits 0%
      egitim: 3,
    };

    it('rejects active status with response_count < min_responses, weight sum != 100, and invalid metadata fields', () => {
      expect(() =>
        validateSurveyWeights({
          schema_version: 1,
          status: 'active',
          response_count: 10,
          min_responses: 50,
          weights: validWeights,
        })
      ).toThrow(/response_count \(10\) < min_responses \(50\)/i);

      expect(() =>
        validateSurveyWeights({
          schema_version: 1,
          status: 'active',
          response_count: 50,
          min_responses: 50,
          weights: { ...validWeights, gida: 30 }, // sum = 105
        })
      ).toThrow(/100\.00/);

      expect(() =>
        validateSurveyWeights({
          schema_version: 1,
          status: 'active',
          response_count: 50,
          min_responses: 50,
          weights: null,
        })
      ).toThrow(/ağırlık nesnesi/i);

      expect(() =>
        validateSurveyWeights({
          schema_version: 1,
          status: 'collecting',
          response_count: 5,
          min_responses: 50,
          weights: { ...validWeights, gida: 20 }, // non-null weights on collecting still validated for 100 sum
        })
      ).toThrow(/100\.00/);

      expect(() =>
        validateSurveyWeights({
          schema_version: 1,
          status: 'unknown_status',
          response_count: 0,
          min_responses: 50,
          weights: null,
        })
      ).toThrow(/geçersiz status/i);

      // Valid active survey with a 0% group weight must pass
      expect(
        validateSurveyWeights({
          schema_version: 1,
          status: 'active',
          response_count: 50,
          min_responses: 50,
          weights: validWeights,
        })
      ).toEqual({ status: 'active', responseCount: 50, minResponses: 50 });
    });
  });
});

describe('validateWebTufeAndWeights annual weights, prelim_as_of_date & 13 main groups', () => {
  it('validates production webtufe_and_weights.json and rejects malformed tuik_weights_by_year or prelim_as_of_date', async () => {
    const prod = JSON.parse(await readFile(resolve(REPO_ROOT, 'data/webtufe_and_weights.json'), 'utf8'));
    expect(() => validateWebTufeAndWeights(prod)).not.toThrow();

    const badYearWeights = structuredClone(prod);
    badYearWeights.tuik_weights_by_year['2027'] = {
      ...prod.tuik_2026_weights,
      gida_alkolsuz: 99, // breaks 100.00 sum
    };
    expect(() => validateWebTufeAndWeights(badYearWeights)).toThrow(/tuik_weights_by_year\.2027/);

    const badPrelimDate = structuredClone(prod);
    badPrelimDate.metadata.prelim_as_of_date = 'not-a-date';
    expect(() => validateWebTufeAndWeights(badPrelimDate)).toThrow(/prelim_as_of_date/);
  });
});
