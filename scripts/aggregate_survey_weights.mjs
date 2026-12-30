#!/usr/bin/env node
/**
 * Hacettepe Price Index — Anonymous Student Survey Weight Aggregator
 *
 * Recursively scans `data/survey/responses/` for anonymous JSON responses,
 * validates schemas, deduplicates by response ID, applies statistical outlier
 * dampening (10% symmetric trimmed mean for n >= 10) and manipulation anomaly
 * guards (extreme-share, duplicate-profile cluster, and hourly-burst checks),
 * computes exact two-tailed 95% Student's t confidence intervals, reports
 * plutocratic (expenditure-weighted) comparison weights alongside primary
 * democratic weights, normalizes weights to exact 100.00% via Hamilton
 * largest-remainder rounding, and atomically writes `data/survey/weights.json`.
 *
 * Zero external dependencies (Node.js 20+ ESM).
 *
 * Optional CLI flags:
 *   --responses-dir <path>   Override responses directory
 *   --output <path>          Override output weights JSON path
 *   --min-responses <int>    Override activation threshold (default: 50)
 */

import { mkdir, readdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const SURVEY_GROUPS = [
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'iletisim',
  'alkol_tutun',
  'egitim',
];

const DEFAULT_MIN_RESPONSES = 50;
const MIN_ACTIVE_GROUPS = 3;
const MIN_TOTAL_TRY = 500;
const MAX_TOTAL_TRY = 250_000;
const SHARE_SUM_TOLERANCE = 0.5;
const TRIM_FRACTION = 0.1;
const MIN_N_FOR_TRIMMING = 10;

// Exact two-tailed 95% Student's t critical values (alpha = 0.05, q = 0.975) for df = 1..30
const STUDENT_T_95_TABLE = [
  0, // df = 0 (unused)
  12.706205, // df = 1
  4.302653, // df = 2
  3.182446, // df = 3
  2.776445, // df = 4
  2.570582, // df = 5
  2.446912, // df = 6
  2.364624, // df = 7
  2.306004, // df = 8
  2.262157, // df = 9
  2.228139, // df = 10
  2.200985, // df = 11
  2.178813, // df = 12
  2.160369, // df = 13
  2.144787, // df = 14
  2.13145, // df = 15
  2.119905, // df = 16
  2.109816, // df = 17
  2.100922, // df = 18
  2.093024, // df = 19
  2.085963, // df = 20
  2.079614, // df = 21
  2.073873, // df = 22
  2.068658, // df = 23
  2.063899, // df = 24
  2.059539, // df = 25
  2.055529, // df = 26
  2.051831, // df = 27
  2.048407, // df = 28
  2.04523, // df = 29
  2.042272, // df = 30
];

const Z_975_EXACT = 1.959963984540054;

const DEFAULT_METHOD_TEXT =
  'Hacettepe öğrencilerine uygulanan harcama payı anketinden hesaplanacak demokratik (%10 kırpılmış ortalama, n>=10) ağırlıklar. Yeterli yanıt (>=50) toplanana kadar site, Kırklareli 2021-22 araştırmasına uyarlanmış proxy ağırlıklarını kullanır.';

/**
 * Returns the two-tailed 95% Student's t critical value t_{0.975, df}.
 * Uses exact tabulated values for df = 1..30 and a 3-term Cornish-Fisher
 * expansion for df > 30 (accurate to < 1e-6). Returns 0 for df <= 0.
 *
 * @param {number} df
 * @returns {number}
 */
export function getStudentTCritical95(df) {
  if (!Number.isFinite(df) || df <= 0) return 0;
  const intDf = Math.floor(df);
  if (intDf <= 30) {
    return STUDENT_T_95_TABLE[intDf];
  }
  const z = Z_975_EXACT;
  const z2 = z * z;
  const z3 = z2 * z;
  const z5 = z3 * z2;
  const z7 = z5 * z2;
  const v = intDf;
  return (
    z +
    (z3 + z) / (4 * v) +
    (5 * z5 + 16 * z3 + 3 * z) / (96 * v * v) +
    (3 * z7 + 19 * z5 + 17 * z3 - 15 * z) / (384 * v * v * v)
  );
}

function parseArgs(argv) {
  let responsesDir = resolve(REPO_ROOT, 'data/survey/responses');
  let outputPath = resolve(REPO_ROOT, 'data/survey/weights.json');
  let minResponsesOverride = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--responses-dir' && argv[i + 1]) {
      responsesDir = resolve(argv[++i]);
    } else if (arg === '--output' && argv[i + 1]) {
      outputPath = resolve(argv[++i]);
    } else if (arg === '--min-responses' && argv[i + 1]) {
      const parsed = Number.parseInt(argv[++i], 10);
      if (Number.isInteger(parsed) && parsed > 0) {
        minResponsesOverride = parsed;
      }
    }
  }

  return { responsesDir, outputPath, minResponsesOverride };
}

function round2(n) {
  return Math.round(n * 100) / 100;
}

function round4(n) {
  return Math.round(n * 10000) / 10000;
}

export async function collectJsonFiles(dir) {
  const results = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return results;
    }
    throw err;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await collectJsonFiles(fullPath);
      results.push(...nested);
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(fullPath);
    }
  }

  results.sort();
  return results;
}

/**
 * @param {any} data
 * @returns {{ ok: true, id: string, total_try: number | null, submitted_at: string | null, shares: Record<string, number> } | { ok: false, reason: string }}
 */
export function validateResponse(data) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    return { ok: false, reason: 'JSON kökü nesne değil' };
  }

  if (typeof data.id !== 'string' || data.id.trim().length === 0) {
    return { ok: false, reason: 'Eksik veya geçersiz id' };
  }

  if (
    data.total_try !== undefined &&
    data.total_try !== null &&
    (typeof data.total_try !== 'number' ||
      !Number.isFinite(data.total_try) ||
      data.total_try < MIN_TOTAL_TRY ||
      data.total_try > MAX_TOTAL_TRY)
  ) {
    return { ok: false, reason: 'total_try geçerli aralık dışında' };
  }

  const rawShares = data.shares;
  if (!rawShares || typeof rawShares !== 'object' || Array.isArray(rawShares)) {
    return { ok: false, reason: 'Eksik shares nesnesi' };
  }

  const shares = {};
  let sum = 0;
  let activeCount = 0;

  for (const key of SURVEY_GROUPS) {
    const val = rawShares[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0 || val > 100) {
      return { ok: false, reason: `Geçersiz pay değeri (${key})` };
    }
    shares[key] = val;
    sum += val;
    if (val > 0) activeCount += 1;
  }

  if (activeCount < MIN_ACTIVE_GROUPS) {
    return { ok: false, reason: `En az ${MIN_ACTIVE_GROUPS} grup > 0 olmalı` };
  }

  if (Math.abs(sum - 100) > SHARE_SUM_TOLERANCE) {
    return { ok: false, reason: `Pay toplamı 100'den sapıyor (${sum.toFixed(2)})` };
  }

  // Re-scale exact response shares to 100.0 so tiny rounding noise doesn't accumulate
  /** @type {Record<string, number>} */
  const exactShares = {};
  for (const key of SURVEY_GROUPS) {
    exactShares[key] = (shares[key] / sum) * 100;
  }

  return {
    ok: true,
    id: data.id.trim(),
    total_try: typeof data.total_try === 'number' ? data.total_try : null,
    submitted_at: typeof data.submitted_at === 'string' ? data.submitted_at.trim() : null,
    shares: exactShares,
  };
}

export function computeMedian(sortedValues) {
  const n = sortedValues.length;
  if (n === 0) return 0;
  const mid = Math.floor(n / 2);
  if (n % 2 === 1) {
    return sortedValues[mid];
  }
  return (sortedValues[mid - 1] + sortedValues[mid]) / 2;
}

/**
 * Computes symmetric trimmed mean on a pre-sorted ascending array.
 * For n < minNForTrimming (default 10), falls back to the untrimmed arithmetic mean (k = 0).
 *
 * @param {number[]} sortedValues
 * @param {number} [trimFraction=0.1]
 * @param {number} [minNForTrimming=10]
 * @returns {{ mean: number, trimCount: number, effectiveN: number }}
 */
export function computeTrimmedMean(
  sortedValues,
  trimFraction = TRIM_FRACTION,
  minNForTrimming = MIN_N_FOR_TRIMMING
) {
  const n = sortedValues.length;
  if (n === 0) return { mean: 0, trimCount: 0, effectiveN: 0 };
  const trimCount =
    n >= minNForTrimming && trimFraction > 0 && trimFraction < 0.5
      ? Math.floor(n * trimFraction)
      : 0;
  const slice = sortedValues.slice(trimCount, n - trimCount);
  const sum = slice.reduce((acc, v) => acc + v, 0);
  return {
    mean: sum / slice.length,
    trimCount,
    effectiveN: slice.length,
  };
}

/**
 * Largest-remainder (Hamilton) normalization in basis points so rounded 2-decimal
 * weights sum to exact 100.00 across all 9 survey expenditure groups.
 *
 * @param {Record<string, number>} rawMeans
 * @returns {Record<string, number>}
 */
export function normalizeWeightsTo100(rawMeans) {
  const totalRaw = SURVEY_GROUPS.reduce((acc, k) => acc + (rawMeans[k] ?? 0), 0);
  if (totalRaw <= 0) {
    const empty = {};
    for (const key of SURVEY_GROUPS) empty[key] = 0;
    return empty;
  }

  const scaled = SURVEY_GROUPS.map((key) => {
    const exactBasisPts = ((rawMeans[key] ?? 0) / totalRaw) * 10000;
    const floored = Math.floor(exactBasisPts);
    return {
      key,
      floored,
      remainder: exactBasisPts - floored,
    };
  });

  const remaining = 10000 - scaled.reduce((sum, s) => sum + s.floored, 0);
  const byRemainder = [...scaled].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remaining; i += 1) {
    byRemainder[i].floored += 1;
  }

  /** @type {Record<string, number>} */
  const weights = {};
  for (const entry of scaled) {
    weights[entry.key] = round2(entry.floored / 100);
  }
  return weights;
}

/**
 * Computes expenditure-weighted (plutocratic) comparison weights for all valid
 * responses that provide a positive `total_try`. Returns null when no response
 * contains `total_try`.
 *
 * @param {Array<{ total_try?: number | null, shares: Record<string, number> }>} validResponses
 * @returns {Record<string, number> | null}
 */
export function computePlutocraticWeights(validResponses) {
  const withTotals = validResponses.filter(
    (r) => typeof r.total_try === 'number' && Number.isFinite(r.total_try) && r.total_try > 0
  );
  if (withTotals.length === 0) return null;

  /** @type {Record<string, number>} */
  const groupSpend = {};
  for (const key of SURVEY_GROUPS) groupSpend[key] = 0;

  for (const r of withTotals) {
    for (const key of SURVEY_GROUPS) {
      groupSpend[key] += r.total_try * (r.shares[key] / 100);
    }
  }
  return normalizeWeightsTo100(groupSpend);
}

/**
 * Statistical manipulation & coordinated-submission anomaly detector (Issue #1 item 4).
 * Evaluates three signals:
 *   1. Extreme single-group dominance (any single group >= 85% of total budget)
 *   2. Duplicate rounded share-profile clusters across distinct response IDs
 *   3. Coordinated hourly submission bursts (UTC hour bucket concentration)
 *
 * Severe manipulation holds automatic `status: "active"` activation for manual review.
 *
 * @param {Array<{ id?: string, submitted_at?: string | null, shares: Record<string, number> }>} validResponses
 */
export function detectSurveyAnomalies(validResponses) {
  const n = validResponses.length;
  if (n === 0) {
    return {
      status: 'ok',
      held_for_review: false,
      reasons: [],
      metrics: {
        extreme_profile_count: 0,
        duplicate_cluster_max: 0,
        max_hourly_burst: 0,
        max_hourly_bucket: null,
      },
    };
  }

  let extremeProfileCount = 0;
  /** @type {Map<string, number>} */
  const profileCounts = new Map();
  /** @type {Map<string, number>} */
  const hourCounts = new Map();

  for (const r of validResponses) {
    const vals = SURVEY_GROUPS.map((k) => r.shares[k] ?? 0);
    if (Math.max(...vals) >= 85) {
      extremeProfileCount += 1;
    }

    const sig = vals.map((v) => Math.round(v)).join('|');
    profileCounts.set(sig, (profileCounts.get(sig) ?? 0) + 1);

    if (typeof r.submitted_at === 'string' && r.submitted_at.length >= 13) {
      const hourBucket = r.submitted_at.slice(0, 13);
      hourCounts.set(hourBucket, (hourCounts.get(hourBucket) ?? 0) + 1);
    }
  }

  let duplicateClusterMax = 0;
  for (const count of profileCounts.values()) {
    if (count > duplicateClusterMax) duplicateClusterMax = count;
  }

  let maxHourlyBurst = 0;
  let maxHourlyBucket = null;
  for (const [bucket, count] of hourCounts.entries()) {
    if (count > maxHourlyBurst) {
      maxHourlyBurst = count;
      maxHourlyBucket = bucket;
    }
  }

  const reasons = [];
  let severe = false;

  const extremeShare = extremeProfileCount / n;
  if (extremeProfileCount >= 3 && extremeShare >= 0.2) {
    severe = true;
    reasons.push(
      `Aşırı tek-grup baskınlığı (>=%85): ${extremeProfileCount}/${n} yanıt (%${round2(extremeShare * 100)})`
    );
  } else if (extremeProfileCount >= 2 && extremeShare >= 0.1) {
    reasons.push(
      `Uyarı — yüksek tek-grup payı (>=%85): ${extremeProfileCount}/${n} yanıt`
    );
  }

  const dupShare = duplicateClusterMax / n;
  if (duplicateClusterMax >= 5 && dupShare >= 0.25) {
    severe = true;
    reasons.push(
      `Özdeş harcama profili kümesi: ${duplicateClusterMax}/${n} yanıt (%${round2(dupShare * 100)})`
    );
  } else if (duplicateClusterMax >= 3 && dupShare >= 0.2) {
    reasons.push(
      `Uyarı — tekrarlayan harcama profili kümesi: ${duplicateClusterMax}/${n} yanıt`
    );
  }

  const burstShare = maxHourlyBurst / n;
  if (
    (maxHourlyBurst >= 15 && burstShare >= 0.35) ||
    (maxHourlyBurst >= 10 &&
      burstShare >= 0.35 &&
      (extremeProfileCount >= 3 || duplicateClusterMax >= 5))
  ) {
    severe = true;
    reasons.push(
      `Saatlik gönderim patlaması (${maxHourlyBucket}Z): ${maxHourlyBurst}/${n} yanıt (%${round2(burstShare * 100)})`
    );
  }

  return {
    status: severe ? 'hold' : reasons.length > 0 ? 'warning' : 'ok',
    held_for_review: severe,
    reasons,
    metrics: {
      extreme_profile_count: extremeProfileCount,
      duplicate_cluster_max: duplicateClusterMax,
      max_hourly_burst: maxHourlyBurst,
      max_hourly_bucket: maxHourlyBucket,
    },
  };
}

/**
 * Computes democratic survey group weights (10% symmetric trimmed mean when n >= 10,
 * arithmetic mean when n < 10), exact Student's t 95% confidence intervals using
 * Winsorized variance for trimmed means (reduces identically to classical sample SE
 * with df = n - 1 when k = 0), and plutocratic expenditure-weighted comparison weights.
 *
 * @param {Array<{ total_try?: number | null, shares: Record<string, number> }>} validResponses
 */
export function computeGroupStats(validResponses) {
  const n = validResponses.length;
  /** @type {Record<string, number>} */
  const robustMeans = {};
  /** @type {Record<string, { mean: number, raw_mean: number, median: number, std_dev: number, se: number, ci95_margin: number, ci95_low: number, ci95_high: number, df: number, t_critical: number }>} */
  const uncertainty = {};

  const trimCount = n >= MIN_N_FOR_TRIMMING ? Math.floor(n * TRIM_FRACTION) : 0;
  const df = Math.max(0, n - 2 * trimCount - 1);
  const tCritical = getStudentTCritical95(df);

  for (const key of SURVEY_GROUPS) {
    const values = validResponses.map((r) => r.shares[key]);
    const sorted = [...values].sort((a, b) => a - b);

    const rawMean = values.reduce((acc, v) => acc + v, 0) / n;
    const { mean: trimmedMean } = computeTrimmedMean(sorted, TRIM_FRACTION, MIN_N_FOR_TRIMMING);
    const median = computeMedian(sorted);

    // Classical sample SD for descriptive transparency
    let sampleVariance = 0;
    if (n > 1) {
      let sqSum = 0;
      for (const v of values) {
        const diff = v - rawMean;
        sqSum += diff * diff;
      }
      sampleVariance = sqSum / (n - 1);
    }
    const stdDev = Math.sqrt(sampleVariance);

    // Tukey-McLaughlin Winsorized SE for the trimmed mean (equals stdDev / sqrt(n) when trimCount === 0)
    let se = 0;
    if (df > 0 && n > 1) {
      if (trimCount === 0) {
        se = stdDev / Math.sqrt(n);
      } else {
        const lowCap = sorted[trimCount];
        const highCap = sorted[n - 1 - trimCount];
        const winsorized = sorted.map((v) => Math.max(lowCap, Math.min(highCap, v)));
        const wMean = winsorized.reduce((acc, v) => acc + v, 0) / n;
        let wSqSum = 0;
        for (const v of winsorized) {
          const diff = v - wMean;
          wSqSum += diff * diff;
        }
        const winsorizedSd = Math.sqrt(wSqSum / (n - 1));
        const keptFraction = (n - 2 * trimCount) / n;
        se = winsorizedSd / (keptFraction * Math.sqrt(n));
      }
    }

    const ci95Margin = se * tCritical;
    const ci95Low = Math.max(0, trimmedMean - ci95Margin);
    const ci95High = Math.min(100, trimmedMean + ci95Margin);

    robustMeans[key] = trimmedMean;
    uncertainty[key] = {
      mean: round2(trimmedMean),
      raw_mean: round2(rawMean),
      median: round2(median),
      std_dev: round2(stdDev),
      se: round2(se),
      ci95_margin: round2(ci95Margin),
      ci95_low: round2(ci95Low),
      ci95_high: round2(ci95High),
      df,
      t_critical: round4(tCritical),
    };
  }

  const normalizedWeights = normalizeWeightsTo100(robustMeans);
  const plutocraticWeights = computePlutocraticWeights(validResponses);
  const estimatorMeta = {
    weighting_basis: 'democratic_equal_student',
    estimator: trimCount > 0 ? 'trimmed_mean_10pct' : 'arithmetic_mean',
    trim_fraction: trimCount > 0 ? TRIM_FRACTION : 0,
    trimmed_each_tail: trimCount,
    ci_method: 'student_t_95',
    df,
    t_critical: round4(tCritical),
    rounding_method: 'hamilton_largest_remainder_bps',
    plutocratic_comparison_included: plutocraticWeights !== null,
    sampling_note:
      'Gönüllü katılımlı olasılıksız (non-probability) kampüs anketi; güven aralıkları yalnızca gözlenen örneklem içi varyansı yansıtır ve seçim yanlılığını kapsamaz.',
    revision_policy:
      'Ağırlık güncellemeleri geriye dönük revizyon yapılmadan yıllık Aralık zincirleme (chain-linking) kuralı ile uygulanır.',
  };

  return { normalizedWeights, uncertainty, plutocraticWeights, estimatorMeta };
}

export async function readExistingConfig(outputPath) {
  let raw;
  try {
    raw = await readFile(outputPath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return {
        minResponses: DEFAULT_MIN_RESPONSES,
        method: DEFAULT_METHOD_TEXT,
        existingDoc: null,
      };
    }
    throw new Error(`Mevcut weights.json okunamadı (${outputPath}): ${err?.message || String(err)}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Mevcut weights.json bozuk JSON (${outputPath}): ${err?.message || String(err)}`);
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error(`Mevcut weights.json geçersiz kök nesne (${outputPath})`);
  }

  return {
    minResponses:
      Number.isInteger(parsed.min_responses) && parsed.min_responses > 0
        ? parsed.min_responses
        : DEFAULT_MIN_RESPONSES,
    method:
      typeof parsed.method === 'string' && parsed.method.trim().length > 0
        ? parsed.method
        : DEFAULT_METHOD_TEXT,
    existingDoc: parsed,
  };
}

function semanticWeightsSnapshot(doc) {
  if (!doc || typeof doc !== 'object') return null;
  return {
    schema_version: doc.schema_version ?? 1,
    response_count: doc.response_count ?? 0,
    min_responses: doc.min_responses ?? DEFAULT_MIN_RESPONSES,
    status: doc.status ?? 'collecting',
    method: doc.method ?? DEFAULT_METHOD_TEXT,
    methodology: doc.methodology ?? null,
    weights: doc.weights ?? null,
    preliminary_weights: doc.preliminary_weights ?? null,
    plutocratic_weights: doc.plutocratic_weights ?? null,
    uncertainty: doc.uncertainty ?? null,
    anomaly_report: doc.anomaly_report ?? null,
  };
}

async function atomicWriteJson(targetPath, payload) {
  await mkdir(dirname(targetPath), { recursive: true });
  const tmpPath = `${targetPath}.tmp.${process.pid}.${Date.now()}`;
  const serialized = `${JSON.stringify(payload, null, 2)}\n`;
  try {
    await writeFile(tmpPath, serialized, 'utf8');
    await rename(tmpPath, targetPath);
  } catch (err) {
    try {
      await unlink(tmpPath);
    } catch {
      // Ignore cleanup error
    }
    throw err;
  }
}

async function main() {
  const { responsesDir, outputPath, minResponsesOverride } = parseArgs(
    process.argv.slice(2)
  );
  const existing = await readExistingConfig(outputPath);
  const minResponses = minResponsesOverride ?? existing.minResponses;

  const files = await collectJsonFiles(responsesDir);
  const seenIds = new Set();
  const validResponses = [];
  let invalidCount = 0;
  let duplicateCount = 0;

  for (const filePath of files) {
    const relLabel = relative(REPO_ROOT, filePath);
    let parsed;
    try {
      const raw = await readFile(filePath, 'utf8');
      parsed = JSON.parse(raw);
    } catch (err) {
      invalidCount += 1;
      console.warn(`[skip] JSON okunamadı (${relLabel}): ${err.message}`);
      continue;
    }

    const check = validateResponse(parsed);
    if (!check.ok) {
      invalidCount += 1;
      console.warn(`[skip] Geçersiz yanıt (${relLabel}): ${check.reason}`);
      continue;
    }

    if (seenIds.has(check.id)) {
      duplicateCount += 1;
      console.warn(`[skip] Yinelenen id (${check.id}) atlandı: ${relLabel}`);
      continue;
    }

    seenIds.add(check.id);
    validResponses.push(check);
  }

  const responseCount = validResponses.length;
  const anomalyReport = detectSurveyAnomalies(validResponses);
  const meetsThreshold = responseCount >= minResponses;
  const isActive = meetsThreshold && !anomalyReport.held_for_review;
  const status = isActive ? 'active' : 'collecting';

  if (meetsThreshold && anomalyReport.held_for_review) {
    console.warn(
      `[survey-weights] ANOMALY HOLD: activation paused for manual review (${anomalyReport.reasons.join('; ')})`
    );
  }

  let output;
  if (responseCount === 0) {
    output = {
      schema_version: 1,
      generated_at: null,
      response_count: 0,
      min_responses: minResponses,
      status: 'collecting',
      method: existing.method,
      weights: null,
      uncertainty: null,
    };
  } else {
    const { normalizedWeights, uncertainty, plutocraticWeights, estimatorMeta } =
      computeGroupStats(validResponses);
    const weightSum = round2(
      SURVEY_GROUPS.reduce((acc, k) => acc + normalizedWeights[k], 0)
    );
    if (Math.abs(weightSum - 100) > 0.001) {
      throw new Error(`Normalize ağırlık toplamı 100.00 değil: ${weightSum}`);
    }

    output = {
      schema_version: 1,
      generated_at: new Date().toISOString(),
      response_count: responseCount,
      min_responses: minResponses,
      status,
      method: existing.method,
      methodology: estimatorMeta,
      weights: isActive ? normalizedWeights : null,
      ...(isActive ? {} : { preliminary_weights: normalizedWeights }),
      ...(plutocraticWeights ? { plutocratic_weights: plutocraticWeights } : {}),
      uncertainty,
      anomaly_report: anomalyReport,
    };
  }

  const prevSemantic = semanticWeightsSnapshot(existing.existingDoc);
  const nextSemantic = semanticWeightsSnapshot(output);
  if (
    prevSemantic &&
    JSON.stringify(prevSemantic) === JSON.stringify(nextSemantic)
  ) {
    console.log(
      `[survey-weights] unchanged (scanned=${files.length} valid=${responseCount} invalid=${invalidCount} duplicate=${duplicateCount} status=${status} min=${minResponses}) -> skipped write`
    );
    return;
  }

  await atomicWriteJson(outputPath, output);

  console.log(
    `[survey-weights] scanned=${files.length} valid=${responseCount} invalid=${invalidCount} duplicate=${duplicateCount} status=${status} min=${minResponses} -> ${outputPath}`
  );
}

const isCliEntry =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
  main().catch((err) => {
    console.error('[survey-weights] Hata:', err);
    process.exit(1);
  });
}
