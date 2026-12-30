#!/usr/bin/env node
/**
 * Hacettepe Price Index — Anonymous Student Survey Weight Aggregator
 *
 * Recursively scans `data/survey/responses/` for anonymous JSON responses,
 * validates schemas, deduplicates by response ID, computes mean, median, and
 * 95% confidence intervals per expenditure group, normalizes weights to sum
 * to exactly 100.00%, and atomically writes `data/survey/weights.json`.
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
const Z_95 = 1.96;

const DEFAULT_METHOD_TEXT =
  'Hacettepe öğrencilerine uygulanan harcama payı anketinden hesaplanacak ağırlıklar. Yeterli yanıt (>=50) toplanana kadar site, Kırklareli 2021-22 araştırmasına uyarlanmış proxy ağırlıklarını kullanır.';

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
 * @returns {{ ok: true, id: string, shares: Record<string, number> } | { ok: false, reason: string }}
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

function normalizeWeightsTo100(rawMeans) {
  const totalRaw = SURVEY_GROUPS.reduce((acc, k) => acc + rawMeans[k], 0);
  const weights = {};
  let roundedSum = 0;
  let largestKey = SURVEY_GROUPS[0];
  let largestVal = -1;

  for (const key of SURVEY_GROUPS) {
    const scaled = totalRaw > 0 ? (rawMeans[key] / totalRaw) * 100 : 0;
    const rounded = round2(scaled);
    weights[key] = rounded;
    roundedSum += rounded;
    if (scaled > largestVal) {
      largestVal = scaled;
      largestKey = key;
    }
  }

  const residual = round2(100 - roundedSum);
  if (residual !== 0) {
    weights[largestKey] = round2(weights[largestKey] + residual);
  }

  return weights;
}

/**
 * @param {Array<{ shares: Record<string, number> }>} validResponses
 */
export function computeGroupStats(validResponses) {
  const n = validResponses.length;
  /** @type {Record<string, number>} */
  const rawMeans = {};
  /** @type {Record<string, { mean: number, median: number, std_dev: number, se: number, ci95_margin: number, ci95_low: number, ci95_high: number }>} */
  const uncertainty = {};

  for (const key of SURVEY_GROUPS) {
    const values = validResponses.map((r) => r.shares[key]);
    const sorted = [...values].sort((a, b) => a - b);

    const mean = values.reduce((acc, v) => acc + v, 0) / n;
    const median = computeMedian(sorted);

    let variance = 0;
    if (n > 1) {
      let sqSum = 0;
      for (const v of values) {
        const diff = v - mean;
        sqSum += diff * diff;
      }
      variance = sqSum / (n - 1);
    }

    const stdDev = Math.sqrt(variance);
    const se = n > 1 ? stdDev / Math.sqrt(n) : 0;
    const ci95Margin = se * Z_95;
    const ci95Low = Math.max(0, mean - ci95Margin);
    const ci95High = Math.min(100, mean + ci95Margin);

    rawMeans[key] = mean;
    uncertainty[key] = {
      mean: round2(mean),
      median: round2(median),
      std_dev: round2(stdDev),
      se: round2(se),
      ci95_margin: round2(ci95Margin),
      ci95_low: round2(ci95Low),
      ci95_high: round2(ci95High),
    };
  }

  const normalizedWeights = normalizeWeightsTo100(rawMeans);
  return { normalizedWeights, uncertainty };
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
    weights: doc.weights ?? null,
    preliminary_weights: doc.preliminary_weights ?? null,
    uncertainty: doc.uncertainty ?? null,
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
  const isActive = responseCount >= minResponses;
  const status = isActive ? 'active' : 'collecting';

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
    const { normalizedWeights, uncertainty } = computeGroupStats(validResponses);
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
      weights: isActive ? normalizedWeights : null,
      ...(isActive ? {} : { preliminary_weights: normalizedWeights }),
      uncertainty,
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
    console.error('[survey-weights] Fatal error:', err);
    process.exit(1);
  });
}
