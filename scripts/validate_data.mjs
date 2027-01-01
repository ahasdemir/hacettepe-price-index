#!/usr/bin/env node
/**
 * Hacettepe Price Index — Dataset Integrity Validator (CI Gate)
 *
 * Validates:
 *   - `data/automated_snapshots.json` (schema, dates, source integrity, freshness)
 *   - `data/snapshot_archive/*.json` (optional: monthly archived snapshot runs)
 *   - `data/prices.json` (unique IDs, item names, sorted non-future dates, finite positive prices,
 *     snake_case price_min/price_max bounds, outlier/typo guards, confidence enum, tariff_ref integrity)
 *   - `SNAPSHOT_MAPPINGS` -> `data/prices.json` cross-file referential integrity
 *   - `data/webtufe_and_weights.json` (weight sums 100.00 ±0.02, monthly continuity, finite bounds,
 *     food / apparel / alctob / comms subgroups)
 *   - `data/survey/weights.json` (optional: schema, canonical 9-group SURVEY_GROUPS keys,
 *     active/preliminary weight sums 100.00 ±0.02, uncertainty CI bounds)
 *   - `data/survey/responses/ (recursive .json)` (optional: schema, canonical share keys, share sum,
 *     total_try bounds, duplicate ID guard, strict no-PII allowlist)
 *   - `data/quarantine_anomalies.json` (optional: anomaly quarantine store schema)
 *
 * Zero external dependencies (Node.js 20+ built-ins + local scripts).
 */

import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { SNAPSHOT_MAPPINGS } from './sync_snapshots_to_prices.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-\d{2}$/;
const ARCHIVE_FILENAME_RE = /^\d{4}-\d{2}\.json$/;

export const WEIGHT_SUM_TOLERANCE = 0.02;
export const SNAPSHOT_STALE_DAYS = 14;
export const CONSECUTIVE_FAILURE_ALERT_DAYS = 3;
export const CONSECUTIVE_DEGRADED_ALERT_DAYS = 3;
export const PERSISTENT_MISSING_SKU_DAYS = 7;
export const CRITICAL_SNAPSHOT_SOURCES = ['webtufe', 'sok_market'];
export const VALID_SOURCE_STATUSES = new Set(['ok', 'partial', 'blocked', 'error']);
export const MAX_PRICE_TRY = 1_000_000;
export const MAX_SINGLE_STEP_RATIO = 10;
export const MIN_SINGLE_STEP_RATIO = 0.1;
export const MAX_LONG_GAP_STEP_RATIO = 50;

/**
 * Canonical 9-group student expenditure survey keys matching `api/survey.ts`
 * and `scripts/aggregate_survey_weights.mjs`.
 */
export const SURVEY_GROUPS = [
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

export const SURVEY_MIN_TOTAL_TRY = 500;
export const SURVEY_MAX_TOTAL_TRY = 250_000;
export const SURVEY_SHARE_SUM_TOLERANCE = 0.5;
export const SURVEY_MIN_ACTIVE_GROUPS = 3;

export const ALLOWED_SURVEY_RESPONSE_KEYS = new Set([
  'schema_version',
  'id',
  'submitted_at',
  'total_try',
  'shares',
  'demographics',
]);

export const ALLOWED_SURVEY_DEMOGRAPHIC_KEYS = new Set([
  'campus',
  'housing',
  'degree',
  'grade',
]);

const ALLOWED_DEMOGRAPHIC_ENUMS = {
  campus: new Set(['beytepe', 'sihhiye', 'diger']),
  housing: new Set(['hu_yurt', 'kyk', 'ozel_yurt', 'ev_kira', 'aile_yani']),
  degree: new Set(['lisans', 'yuksek_lisans', 'doktora']),
  grade: new Set(['hazirlik', '1', '2', '3', '4', '5+', 'lisansustu']),
};

/**
 * Canonical confidence enum matching `ConfidenceLevel` in `src/types/index.ts`
 * and all observations in `data/prices.json`.
 */
export const VALID_CONFIDENCE_LEVELS = new Set([
  'verified',
  'webtufe',
  'press_reported',
  'catalog_archive',
  'community_reported',
  'community_estimate',
]);

export const VALID_SURVEY_STATUSES = new Set([
  'collecting',
  'active',
  'paused',
  'archived',
]);

export const VALID_QUARANTINE_STATUSES = new Set([
  'pending_review',
  'approved',
  'rejected',
  'dismissed',
]);

export const VALID_QUARANTINE_KINDS = new Set([
  'out_of_bounds',
  'single_step_ratio',
]);

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isPlainObject(v) {
  return Boolean(v) && typeof v === 'object' && !Array.isArray(v);
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
}

function isValidIsoTimestamp(s) {
  return typeof s === 'string' && s.trim().length > 0 && !Number.isNaN(Date.parse(s));
}

export function isValidIsoDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() + 1 === m &&
    dt.getUTCDate() === d
  );
}

export function isValidPeriod(s) {
  if (typeof s !== 'string' || !PERIOD_RE.test(s)) return false;
  const m = Number(s.slice(5, 7));
  return m >= 1 && m <= 12;
}

export function nextPeriod(ym) {
  const [y, m] = ym.split('-').map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, '0')}`;
}

async function readJson(relPath, { optional = false } = {}) {
  const fullPath = resolve(REPO_ROOT, relPath);
  let raw;
  try {
    raw = await readFile(fullPath, 'utf8');
  } catch (err) {
    if (optional && err?.code === 'ENOENT') return null;
    throw new Error(`${relPath}: dosya okunamadı (${err?.message || String(err)})`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(`${relPath}: bozuk JSON (${err?.message || String(err)})`);
  }
}

function assertExactKeySet(obj, expectedKeys, label) {
  const expectedSet = new Set(expectedKeys);
  const actualKeys = Object.keys(obj);
  const missing = expectedKeys.filter((k) => !Object.hasOwn(obj, k));
  const unknown = actualKeys.filter((k) => !expectedSet.has(k));
  assert(
    missing.length === 0,
    `${label}: eksik kanonik anahtar(lar): ${missing.join(', ')}`
  );
  assert(
    unknown.length === 0,
    `${label}: bilinmeyen anahtar(lar): ${unknown.join(', ')}`
  );
}

function validateWeightMap(
  weightsObj,
  label,
  { allowZero = false, expectedKeys = null, tolerance = WEIGHT_SUM_TOLERANCE } = {}
) {
  assert(
    isPlainObject(weightsObj),
    `${label}: geçerli bir ağırlık nesnesi bekleniyor`
  );
  const entries = Object.entries(weightsObj);
  assert(entries.length > 0, `${label}: boş ağırlık nesnesi`);

  if (expectedKeys) {
    assertExactKeySet(weightsObj, expectedKeys, label);
  }

  let sum = 0;
  for (const [key, val] of entries) {
    assert(
      isFiniteNumber(val) && (allowZero ? val >= 0 : val > 0) && val <= 100,
      `${label}: geçersiz ağırlık değeri (${key}=${val})`
    );
    sum += val;
  }

  assert(
    Math.abs(sum - 100) <= tolerance,
    `${label}: ağırlık toplamı 100.00 (±${tolerance}) olmalı, bulunan=${sum.toFixed(4)}`
  );
  return { sum, keys: entries.map(([k]) => k) };
}

function validateSnapshotRunSources(run, label) {
  assert(
    isPlainObject(run.sources),
    `${label}: ${run.date} için sources nesnesi eksik`
  );

  for (const [sourceKey, sourceObj] of Object.entries(run.sources)) {
    if (sourceObj === null || sourceObj === undefined) continue;
    assert(
      isPlainObject(sourceObj),
      `${label}: ${sourceKey} kaynağı ${run.date} için nesne olmalı`
    );
    if (sourceKey === 'osym_fees') {
      assert(
        typeof sourceObj.status === 'string',
        `${label}: osym_fees status missing on ${run.date}`
      );
    }
    if (sourceObj.status !== undefined) {
      assert(
        typeof sourceObj.status === 'string' && VALID_SOURCE_STATUSES.has(sourceObj.status),
        `${label}: ${sourceKey} geçersiz status=${JSON.stringify(sourceObj.status)} on ${run.date}`
      );
    }
  }

  const osym = run.sources.osym_fees;
  if (osym && osym.status === 'ok') {
    assert(
      Array.isArray(osym.data?.guides) && osym.data.guides.length > 0,
      `${label}: osym_fees guides missing on ${run.date}`
    );
    assert(
      (Array.isArray(osym.data?.verified_fee_registry) &&
        osym.data.verified_fee_registry.length >= 6) ||
        (Number.isInteger(osym.data?.registry_item_count) &&
          osym.data.registry_item_count >= 6),
      `${label}: osym_fees registry incomplete on ${run.date}`
    );
  }

  const sksdbPage = run.sources.hacettepe_sksdb?.data?.pages?.atletik_ucretleri;
  if (sksdbPage && sksdbPage.http_status === 200) {
    assert(
      Array.isArray(sksdbPage.tariff_tables) && sksdbPage.tariff_tables.length > 0,
      `${label}: atletik tariff tables missing on ${run.date}`
    );
  }

  const webtufe = run.sources.webtufe;
  const subgroupMonthly = webtufe?.data?.subgroup_monthly_series;
  const isHtmlFallback = webtufe?.data?.parser_mode === 'html_fallback';
  const webtufeFailed = webtufe?.status === 'error' || webtufe?.status === 'blocked';
  // html_fallback mode intentionally has no RSC subgroup monthly arrays; never brick CI on fallback runs.
  if (subgroupMonthly && !isHtmlFallback && !webtufeFailed) {
    assert(
      Array.isArray(subgroupMonthly.apparel) && subgroupMonthly.apparel.length >= 5,
      `${label}: apparel subgroup series missing on ${run.date}`
    );
    assert(
      Array.isArray(subgroupMonthly.alctob) && subgroupMonthly.alctob.length >= 4,
      `${label}: alctob subgroup series missing on ${run.date}`
    );
  }
}

/**
 * Validates automated_snapshots.json schema, prevents total-failure runs from
 * masking dataset staleness, tracks per-source freshness / consecutive outages /
 * persistent missing SKUs, and optionally enforces strict freshness in CI.
 *
 * @param {any} snapshots
 * @param {{ now?: Date, strictFreshness?: boolean }} [options]
 */
export function validateSnapshots(
  snapshots,
  { now = new Date(), strictFreshness = false } = {}
) {
  assert(
    isPlainObject(snapshots) && Array.isArray(snapshots.runs),
    'automated_snapshots.json: `runs` dizisi bulunamadı'
  );
  assert(snapshots.runs.length > 0, 'automated_snapshots.json: `runs` dizisi boş');

  const warnings = [];
  /** @type {Array<{ severity: 'critical' | 'warning', kind: string, source: string, message: string, details?: Record<string, any> }>} */
  const alerts = [];
  let prevDate = '';

  let anyRunHasSources = false;
  /** @type {string | null} */
  let lastHealthyDate = null;
  let latestRunAllFailed = false;
  const observedSources = new Set();

  for (let idx = 0; idx < snapshots.runs.length; idx += 1) {
    const run = snapshots.runs[idx];
    assert(
      isPlainObject(run),
      'automated_snapshots.json: geçersiz run kaydı'
    );
    assert(
      isValidIsoDate(run.date),
      `automated_snapshots.json: geçersiz run tarihi ${JSON.stringify(run.date)}`
    );
    assert(
      run.date > prevDate,
      `automated_snapshots.json: sıralı olmayan veya yinelenen run tarihi (${run.date} <= ${prevDate})`
    );
    prevDate = run.date;

    validateSnapshotRunSources(run, 'automated_snapshots.json');

    const sourceEntries = Object.entries(run.sources).filter(
      ([, v]) => isPlainObject(v) && typeof v.status === 'string'
    );
    if (sourceEntries.length > 0) {
      anyRunHasSources = true;
      let okCount = 0;
      let partialCount = 0;
      for (const [srcKey, srcVal] of sourceEntries) {
        observedSources.add(srcKey);
        if (srcVal.status === 'ok') okCount += 1;
        else if (srcVal.status === 'partial') partialCount += 1;
      }
      if (okCount > 0 || partialCount > 0) {
        lastHealthyDate = run.date;
      }
      if (idx === snapshots.runs.length - 1 && okCount === 0 && partialCount === 0) {
        latestRunAllFailed = true;
      }
    }
  }

  if (anyRunHasSources) {
    assert(
      lastHealthyDate !== null,
      'automated_snapshots.json: kullanılabilir (ok/partial) kaynak içeren hiç koşu yok — tüm kaynaklar başarısız/engelli'
    );
  }

  const latestDate = prevDate;
  const effectiveFreshDate = anyRunHasSources ? lastHealthyDate : latestDate;
  const effectiveMs = Date.parse(`${effectiveFreshDate}T00:00:00Z`);
  const nowUtcMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const ageDays = Math.floor((nowUtcMidnightMs - effectiveMs) / 86_400_000);

  if (latestRunAllFailed) {
    const msg = `automated_snapshots.json: son koşu (${latestDate}) tüm kaynaklarda başarısız/engelli (son sağlıklı koşu: ${lastHealthyDate})`;
    warnings.push(msg);
    alerts.push({
      severity: 'critical',
      kind: 'total_failure',
      source: 'all',
      message: msg,
      details: { latestDate, lastHealthyDate },
    });
  }

  if (ageDays > SNAPSHOT_STALE_DAYS) {
    const msg = `automated_snapshots.json: son çalıştırma (${effectiveFreshDate}) ${ageDays} gün eski (eşik: >${SNAPSHOT_STALE_DAYS} gün)`;
    warnings.push(msg);
    alerts.push({
      severity: 'critical',
      kind: 'snapshot_stale',
      source: 'all',
      message: msg,
      details: { effectiveFreshDate, ageDays, thresholdDays: SNAPSHOT_STALE_DAYS },
    });
  }

  /** @type {Record<string, any>} */
  const sourceHealth = {};
  for (const srcKey of [...observedSources].sort()) {
    const runsWithSrc = snapshots.runs.filter(
      (r) => isPlainObject(r.sources?.[srcKey]) && typeof r.sources[srcKey].status === 'string'
    );
    const latestSrc = runsWithSrc[runsWithSrc.length - 1]?.sources[srcKey];
    let lastOkDate = null;
    let lastUsableDate = null;
    for (const r of runsWithSrc) {
      const st = r.sources[srcKey].status;
      if (st === 'ok') {
        lastOkDate = r.date;
        lastUsableDate = r.date;
      } else if (st === 'partial') {
        lastUsableDate = r.date;
      }
    }

    let consecutiveFailures = 0;
    for (let i = runsWithSrc.length - 1; i >= 0; i -= 1) {
      const st = runsWithSrc[i].sources[srcKey].status;
      if (st === 'error' || st === 'blocked') consecutiveFailures += 1;
      else break;
    }

    let consecutiveDegraded = 0;
    for (let i = runsWithSrc.length - 1; i >= 0; i -= 1) {
      const st = runsWithSrc[i].sources[srcKey].status;
      if (st !== 'ok') consecutiveDegraded += 1;
      else break;
    }

    // Track SKUs missing across N consecutive trailing runs
    const latestMissing = Array.isArray(latestSrc?.data?.missing_tracked_ids)
      ? latestSrc.data.missing_tracked_ids.filter((id) => typeof id === 'string')
      : [];
    const persistentMissingSkus = [];
    for (const sku of latestMissing) {
      let streak = 0;
      for (let i = runsWithSrc.length - 1; i >= 0; i -= 1) {
        const missList = runsWithSrc[i].sources[srcKey]?.data?.missing_tracked_ids;
        if (Array.isArray(missList) && missList.includes(sku)) streak += 1;
        else break;
      }
      if (streak >= PERSISTENT_MISSING_SKU_DAYS) {
        persistentMissingSkus.push({ sku, streak });
      }
    }

    const staleDays =
      lastUsableDate !== null
        ? Math.floor((nowUtcMidnightMs - Date.parse(`${lastUsableDate}T00:00:00Z`)) / 86_400_000)
        : null;

    sourceHealth[srcKey] = {
      latestStatus: latestSrc?.status ?? 'unknown',
      lastOkDate,
      lastUsableDate,
      staleDays,
      consecutiveFailures,
      consecutiveDegraded,
      persistentMissingSkus,
    };

    if (consecutiveFailures >= CONSECUTIVE_FAILURE_ALERT_DAYS) {
      const msg = `${srcKey}: ardışık ${consecutiveFailures} koşudur başarısız/engelli (son kullanılabilir: ${lastUsableDate ?? 'yok'})`;
      warnings.push(msg);
      alerts.push({
        severity: 'critical',
        kind: 'consecutive_failures',
        source: srcKey,
        message: msg,
        details: { consecutiveFailures, lastUsableDate, latestStatus: latestSrc?.status },
      });
    } else if (consecutiveDegraded >= CONSECUTIVE_DEGRADED_ALERT_DAYS) {
      const msg = `${srcKey}: ardışık ${consecutiveDegraded} koşudur kısmi/bozuk (son status=${latestSrc?.status})`;
      warnings.push(msg);
      alerts.push({
        severity: 'warning',
        kind: 'consecutive_degraded',
        source: srcKey,
        message: msg,
        details: { consecutiveDegraded, latestStatus: latestSrc?.status },
      });
    }

    if (persistentMissingSkus.length > 0) {
      const skuDesc = persistentMissingSkus.map((s) => `${s.sku} (${s.streak}g)`).join(', ');
      const msg = `${srcKey}: sürekli eksik takip SKU'su (${skuDesc})`;
      warnings.push(msg);
      alerts.push({
        severity: 'warning',
        kind: 'persistent_missing_sku',
        source: srcKey,
        message: msg,
        details: { persistentMissingSkus },
      });
    }

    if (CRITICAL_SNAPSHOT_SOURCES.includes(srcKey)) {
      if (lastUsableDate === null) {
        const msg = `${srcKey}: kritik kaynak hiçbir koşuda kullanılabilir (ok/partial) veri üretmedi`;
        warnings.push(msg);
        alerts.push({
          severity: 'critical',
          kind: 'source_never_usable',
          source: srcKey,
          message: msg,
        });
      } else if (staleDays !== null && staleDays > SNAPSHOT_STALE_DAYS) {
        const msg = `${srcKey}: kritik kaynak ${staleDays} gündür güncel değil (son kullanılabilir: ${lastUsableDate})`;
        warnings.push(msg);
        alerts.push({
          severity: 'critical',
          kind: 'source_stale',
          source: srcKey,
          message: msg,
          details: { staleDays, lastUsableDate, thresholdDays: SNAPSHOT_STALE_DAYS },
        });
      }
    }
  }

  if (strictFreshness) {
    assert(
      !latestRunAllFailed,
      `automated_snapshots.json (--strict-freshness): son koşu (${latestDate}) tüm kaynaklarda başarısız/engelli`
    );
    assert(
      ageDays <= SNAPSHOT_STALE_DAYS,
      `automated_snapshots.json (--strict-freshness): son sağlıklı koşu (${effectiveFreshDate}) ${ageDays} gün eski (eşik: >${SNAPSHOT_STALE_DAYS} gün)`
    );
    for (const srcKey of CRITICAL_SNAPSHOT_SOURCES) {
      const h = sourceHealth[srcKey];
      if (!h) continue;
      assert(
        h.lastUsableDate !== null,
        `automated_snapshots.json (--strict-freshness): kritik kaynak ${srcKey} hiç kullanılabilir veri üretmedi`
      );
      assert(
        h.staleDays <= SNAPSHOT_STALE_DAYS,
        `automated_snapshots.json (--strict-freshness): kritik kaynak ${srcKey} ${h.staleDays} gündür bayat (son: ${h.lastUsableDate})`
      );
    }
  }

  return {
    runCount: snapshots.runs.length,
    latestDate,
    lastHealthyDate: effectiveFreshDate,
    ageDays,
    latestRunAllFailed,
    sourceHealth,
    alerts,
    warnings,
  };
}

/**
 * @param {any} archive
 * @param {{ expectedPeriod?: string | null, label?: string }} [options]
 */
export function validateSnapshotArchive(
  archive,
  { expectedPeriod = null, label = 'snapshot_archive' } = {}
) {
  assert(isPlainObject(archive), `${label}: kök nesne geçersiz`);
  assert(
    Number.isInteger(archive.schema_version) && archive.schema_version >= 1,
    `${label}: geçersiz schema_version=${archive.schema_version}`
  );
  assert(
    isValidPeriod(archive.period),
    `${label}: geçersiz period=${JSON.stringify(archive.period)}`
  );
  if (expectedPeriod !== null) {
    assert(
      archive.period === expectedPeriod,
      `${label}: dosya dönemi (${expectedPeriod}) ile archive.period (${archive.period}) uyuşmuyor`
    );
  }
  if (archive.last_updated_utc !== null && archive.last_updated_utc !== undefined) {
    assert(
      isValidIsoTimestamp(archive.last_updated_utc),
      `${label}: geçersiz last_updated_utc=${JSON.stringify(archive.last_updated_utc)}`
    );
  }
  assert(
    Array.isArray(archive.runs) && archive.runs.length > 0,
    `${label}: runs dizisi eksik veya boş`
  );

  let prevDate = '';
  for (const run of archive.runs) {
    assert(isPlainObject(run), `${label}: geçersiz run kaydı`);
    assert(
      isValidIsoDate(run.date),
      `${label}: geçersiz run tarihi ${JSON.stringify(run.date)}`
    );
    assert(
      run.date.slice(0, 7) === archive.period,
      `${label}: run tarihi (${run.date}) arşiv dönemi (${archive.period}) dışında`
    );
    assert(
      run.date > prevDate,
      `${label}: sıralı olmayan veya yinelenen run tarihi (${run.date} <= ${prevDate})`
    );
    prevDate = run.date;
    validateSnapshotRunSources(run, label);
  }

  return { period: archive.period, runCount: archive.runs.length };
}

export async function validateSnapshotArchiveDir(archiveDir) {
  let entries;
  try {
    entries = await readdir(archiveDir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === 'ENOENT') {
      return { fileCount: 0, runCount: 0 };
    }
    throw new Error(
      `snapshot_archive okunamadı (${archiveDir}): ${err?.message || String(err)}`
    );
  }

  let fileCount = 0;
  let runCount = 0;

  const files = entries
    .filter((entry) => !entry.name.startsWith('.') && entry.isFile())
    .map((entry) => entry.name)
    .sort();

  for (const fileName of files) {
    const fullPath = join(archiveDir, fileName);
    const label = `snapshot_archive/${fileName}`;
    assert(
      ARCHIVE_FILENAME_RE.test(fileName),
      `${label}: geçersiz arşiv dosya adı (YYYY-MM.json bekleniyor)`
    );
    let parsed;
    try {
      const raw = await readFile(fullPath, 'utf8');
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`${label}: bozuk JSON (${err?.message || String(err)})`);
    }
    const res = validateSnapshotArchive(parsed, {
      expectedPeriod: fileName.slice(0, 7),
      label,
    });
    fileCount += 1;
    runCount += res.runCount;
  }

  return { fileCount, runCount };
}

export function validatePrices(prices, { now = new Date() } = {}) {
  assert(
    isPlainObject(prices) && isPlainObject(prices.categories),
    'prices.json: `categories` nesnesi eksik'
  );

  const maxAllowedDateMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1
  );
  const maxAllowedDate = new Date(maxAllowedDateMs).toISOString().slice(0, 10);

  let itemCount = 0;
  let obsCount = 0;
  const seenItemIds = new Set();
  const tariffRefs = [];

  for (const [catKey, cat] of Object.entries(prices.categories)) {
    assert(
      isPlainObject(cat),
      `prices.json: ${catKey} kategorisi geçerli bir nesne değil`
    );

    // Reference-only categories (e.g. `hacettepe_kyk`) intentionally omit `items`
    // and point to a canonical item via `tariff_ref` instead.
    const isTariffRefCategory =
      cat.items === undefined &&
      typeof cat.tariff_ref === 'string' &&
      cat.tariff_ref.trim().length > 0;

    if (isTariffRefCategory) {
      if (cat.dorms !== undefined) {
        assert(
          Array.isArray(cat.dorms) && cat.dorms.length > 0,
          `prices.json: ${catKey}.dorms boş olmayan bir dizi olmalı`
        );
      }
      tariffRefs.push({ catKey, tariffRef: cat.tariff_ref.trim() });
      continue;
    }

    assert(
      Array.isArray(cat.items),
      `prices.json: ${catKey} kategorisinde 'items' dizisi eksik veya geçersiz`
    );

    for (const item of cat.items) {
      assert(
        isPlainObject(item),
        `prices.json: ${catKey} içinde geçersiz item nesnesi`
      );
      assert(
        typeof item.id === 'string' && item.id.trim().length > 0,
        `prices.json: ${catKey} içinde eksik item.id`
      );
      assert(
        typeof item.name === 'string' && item.name.trim().length > 0,
        `prices.json: ${item.id} için geçerli item.name eksik`
      );
      assert(!seenItemIds.has(item.id), `prices.json: yinelenen item.id (${item.id})`);
      seenItemIds.add(item.id);
      assert(
        Array.isArray(item.observations) && item.observations.length > 0,
        `prices.json: ${item.id} için observations boş`
      );

      itemCount += 1;
      let prevDate = '';
      let prevPrice = null;

      for (const obs of item.observations) {
        assert(
          isPlainObject(obs),
          `prices.json: ${item.id} içinde geçersiz gözlem nesnesi`
        );
        assert(
          isValidIsoDate(obs.date),
          `prices.json: geçersiz tarih ${JSON.stringify(obs.date)} (${item.id})`
        );
        assert(
          obs.date <= maxAllowedDate,
          `prices.json: ileri tarihli gözlem (${item.id} @ ${obs.date} > ${maxAllowedDate})`
        );
        assert(
          obs.date > prevDate,
          `prices.json: sıralı olmayan veya yinelenen tarih (${item.id}: ${obs.date} <= ${prevDate})`
        );
        assert(
          isFiniteNumber(obs.price) && obs.price > 0,
          `prices.json: geçersiz fiyat ${obs.price} (${item.id} @ ${obs.date})`
        );
        assert(
          obs.price <= MAX_PRICE_TRY,
          `prices.json: aşırı yüksek fiyat (${item.id} @ ${obs.date}: ${obs.price} > ${MAX_PRICE_TRY})`
        );

        // Explicitly reject stray camelCase priceMin / priceMax to prevent schema drift
        assert(
          !Object.hasOwn(obs, 'priceMin') && !Object.hasOwn(obs, 'priceMax'),
          `prices.json: camelCase priceMin/priceMax yasak, snake_case price_min/price_max kullanın (${item.id} @ ${obs.date})`
        );

        if (obs.price_min !== undefined) {
          assert(
            isFiniteNumber(obs.price_min) &&
              obs.price_min > 0 &&
              obs.price_min <= MAX_PRICE_TRY,
            `prices.json: geçersiz price_min ${obs.price_min} (${item.id} @ ${obs.date})`
          );
          assert(
            obs.price_min <= obs.price,
            `prices.json: price_min (${obs.price_min}) > price (${obs.price}) (${item.id} @ ${obs.date})`
          );
        }
        if (obs.price_max !== undefined) {
          assert(
            isFiniteNumber(obs.price_max) &&
              obs.price_max > 0 &&
              obs.price_max <= MAX_PRICE_TRY,
            `prices.json: geçersiz price_max ${obs.price_max} (${item.id} @ ${obs.date})`
          );
          assert(
            obs.price <= obs.price_max,
            `prices.json: price (${obs.price}) > price_max (${obs.price_max}) (${item.id} @ ${obs.date})`
          );
        }
        if (obs.price_min !== undefined && obs.price_max !== undefined) {
          assert(
            obs.price_min <= obs.price_max,
            `prices.json: price_min (${obs.price_min}) > price_max (${obs.price_max}) (${item.id} @ ${obs.date})`
          );
        }

        // High-threshold time-aware typo/outlier protection across consecutive observations
        if (prevPrice !== null) {
          const daysBetween = Math.round(
            (Date.parse(`${obs.date}T00:00:00Z`) - Date.parse(`${prevDate}T00:00:00Z`)) /
              86_400_000
          );
          const gapFactor = daysBetween > 365 ? daysBetween / 365 : 1;
          const effectiveMaxRatio = Math.min(
            MAX_LONG_GAP_STEP_RATIO,
            MAX_SINGLE_STEP_RATIO * gapFactor
          );
          const effectiveMinRatio = 1 / effectiveMaxRatio;
          const ratio = obs.price / prevPrice;
          assert(
            ratio <= effectiveMaxRatio && ratio >= effectiveMinRatio,
            `prices.json: aşırı tek-adım fiyat sıçraması/düşüşü (${item.id}: ${prevDate} ${prevPrice} -> ${obs.date} ${obs.price}, oran=${ratio.toFixed(2)}x, izin=[${effectiveMinRatio.toFixed(3)}x, ${effectiveMaxRatio.toFixed(2)}x])`
          );
        }

        assert(
          typeof obs.confidence === 'string' && VALID_CONFIDENCE_LEVELS.has(obs.confidence),
          `prices.json: geçersiz confidence=${JSON.stringify(obs.confidence)} (${item.id} @ ${obs.date}); geçerli değerler: ${[...VALID_CONFIDENCE_LEVELS].join(', ')}`
        );

        prevDate = obs.date;
        prevPrice = obs.price;
        obsCount += 1;
      }
    }
  }

  for (const { catKey, tariffRef } of tariffRefs) {
    assert(
      seenItemIds.has(tariffRef),
      `prices.json: ${catKey}.tariff_ref (${tariffRef}) mevcut bir item.id ile eşleşmiyor`
    );
  }

  assert(
    prices.categories.osym_sinav_ucretleri?.items?.length >= 6,
    'prices.json: osym_sinav_ucretleri kategorisi en az 6 doğrulanmış seri içermeli'
  );

  return { itemCount, obsCount };
}

/**
 * @param {any} prices
 * @param {Array<{ categoryKey: string, itemId: string }>} [mappings]
 */
export function validateSnapshotMappingReferences(prices, mappings = SNAPSHOT_MAPPINGS) {
  assert(
    isPlainObject(prices) && isPlainObject(prices.categories),
    'prices.json: `categories` nesnesi eksik'
  );
  assert(
    Array.isArray(mappings) && mappings.length > 0,
    'SNAPSHOT_MAPPINGS: geçerli bir dizi bekleniyor'
  );

  const itemsByCategory = new Map();
  for (const [catKey, cat] of Object.entries(prices.categories)) {
    if (!Array.isArray(cat?.items)) continue;
    itemsByCategory.set(
      catKey,
      new Set(cat.items.map((item) => item?.id).filter((id) => typeof id === 'string'))
    );
  }

  const missing = [];
  for (const mapping of mappings) {
    const catKey = mapping?.categoryKey;
    const itemId = mapping?.itemId;
    assert(
      typeof catKey === 'string' &&
        catKey.length > 0 &&
        typeof itemId === 'string' &&
        itemId.length > 0,
      `SNAPSHOT_MAPPINGS: geçersiz eşleme girdisi (${JSON.stringify(mapping)})`
    );
    const catItems = itemsByCategory.get(catKey);
    if (!catItems || !catItems.has(itemId)) {
      missing.push(`${catKey}.${itemId}`);
    }
  }

  assert(
    missing.length === 0,
    `SNAPSHOT_MAPPINGS -> prices.json referans hatası: eksik hedef kalem(ler): ${missing.join(', ')}`
  );

  return { checkedCount: mappings.length };
}

function validateSubgroupSummaryRows(rows, label, minCount) {
  assert(
    Array.isArray(rows) && rows.length >= minCount,
    `webtufe_and_weights.json: ${label} subgroup summary array invalid (min=${minCount})`
  );
  for (const row of rows) {
    assert(
      isPlainObject(row) && typeof row.name === 'string' && row.name.trim().length > 0,
      `webtufe_and_weights.json: ${label} subgroup missing name`
    );
    assert(
      isFiniteNumber(row.weight) && row.weight > 0 && row.weight <= 100,
      `webtufe_and_weights.json: invalid ${label} subgroup weight on ${row.name}`
    );
    assert(
      isFiniteNumber(row.mom) && row.mom >= -25 && row.mom <= 50,
      `webtufe_and_weights.json: invalid ${label} subgroup mom on ${row.name}`
    );
    assert(
      isFiniteNumber(row.yoy) && row.yoy >= -50 && row.yoy <= 400,
      `webtufe_and_weights.json: invalid ${label} subgroup yoy on ${row.name}`
    );
    if (row.yoy_contrib !== undefined) {
      assert(
        isFiniteNumber(row.yoy_contrib),
        `webtufe_and_weights.json: invalid ${label} subgroup yoy_contrib on ${row.name}`
      );
    }
  }
}

function validateSubgroupMonthlyRows(rows, label, minCount) {
  assert(
    Array.isArray(rows) && rows.length >= minCount,
    `webtufe_and_weights.json: ${label} subgroup monthly array invalid (min=${minCount})`
  );
  for (const subgroup of rows) {
    assert(
      isPlainObject(subgroup) &&
        typeof subgroup.name === 'string' &&
        subgroup.name.trim().length > 0,
      `webtufe_and_weights.json: ${label} subgroup missing name`
    );
    assert(
      isFiniteNumber(subgroup.weight) && subgroup.weight > 0 && subgroup.weight <= 100,
      `webtufe_and_weights.json: invalid ${label} weight on ${subgroup.name}`
    );
    assert(
      isFiniteNumber(subgroup.mom) && subgroup.mom >= -25 && subgroup.mom <= 50,
      `webtufe_and_weights.json: invalid ${label} mom on ${subgroup.name}`
    );
    assert(
      isFiniteNumber(subgroup.yoy) && subgroup.yoy >= -50 && subgroup.yoy <= 400,
      `webtufe_and_weights.json: invalid ${label} yoy on ${subgroup.name}`
    );
    assert(
      Array.isArray(subgroup.monthly) && subgroup.monthly.length >= 2,
      `webtufe_and_weights.json: ${label} monthly history invalid on ${subgroup.name}`
    );
    let prevSubPeriod = '';
    for (const point of subgroup.monthly) {
      assert(
        isPlainObject(point) && isValidPeriod(point.period),
        `webtufe_and_weights.json: invalid ${label} subgroup period on ${subgroup.name}`
      );
      assert(
        point.period > prevSubPeriod,
        `webtufe_and_weights.json: unsorted ${label} subgroup months on ${subgroup.name}`
      );
      assert(
        isFiniteNumber(point.mom) && point.mom >= -25 && point.mom <= 50,
        `webtufe_and_weights.json: invalid ${label} subgroup monthly mom on ${subgroup.name}`
      );
      prevSubPeriod = point.period;
    }
  }
}

export function validateWebTufeAndWeights(webtufe) {
  assert(
    isPlainObject(webtufe),
    'webtufe_and_weights.json: kök nesne geçersiz'
  );

  // 1. Validate TUIK 2026 weights (covered + excluded = 100.00 ± 0.02, normalized covered = 100.00 ± 0.02)
  const tuik = webtufe.tuik_2026_weights;
  assert(
    isPlainObject(tuik),
    'webtufe_and_weights.json: `tuik_2026_weights` eksik'
  );
  const tuikCoveredEntries = Object.entries(tuik).filter(
    ([k, v]) => k !== 'covered_total' && k !== 'excluded_groups' && typeof v === 'number'
  );
  assert(
    tuikCoveredEntries.length >= 1,
    'webtufe_and_weights.json: `tuik_2026_weights` içinde grup ağırlıkları bulunamadı'
  );
  let tuikCoveredSum = 0;
  for (const [k, v] of tuikCoveredEntries) {
    assert(
      isFiniteNumber(v) && v > 0 && v <= 100,
      `webtufe_and_weights.json: geçersiz tuik_2026_weights.${k}=${v}`
    );
    tuikCoveredSum += v;
  }
  if (tuik.covered_total !== undefined) {
    assert(
      isFiniteNumber(tuik.covered_total) &&
        Math.abs(tuikCoveredSum - tuik.covered_total) <= WEIGHT_SUM_TOLERANCE,
      `webtufe_and_weights.json: tuik_2026_weights kapsanan toplam (${tuikCoveredSum.toFixed(4)}) != covered_total (${tuik.covered_total})`
    );
  }
  const excludedGroups = Array.isArray(tuik.excluded_groups) ? tuik.excluded_groups : [];
  let tuikExcludedSum = 0;
  for (const eg of excludedGroups) {
    assert(
      isPlainObject(eg) && isFiniteNumber(eg.weight) && eg.weight > 0 && eg.weight <= 100,
      `webtufe_and_weights.json: geçersiz excluded_groups girdisi (${JSON.stringify(eg)})`
    );
    tuikExcludedSum += eg.weight;
  }
  const tuikGrandTotal = tuikCoveredSum + tuikExcludedSum;
  assert(
    Math.abs(tuikGrandTotal - 100) <= WEIGHT_SUM_TOLERANCE,
    `webtufe_and_weights.json: tuik_2026_weights toplamı (kapsanan + hariç) 100.00 (±${WEIGHT_SUM_TOLERANCE}) olmalı, bulunan=${tuikGrandTotal.toFixed(4)}`
  );
  const tuikNormalizedSum = tuikCoveredEntries.reduce(
    (acc, [, v]) => acc + (v / tuikCoveredSum) * 100,
    0
  );
  assert(
    Math.abs(tuikNormalizedSum - 100) <= WEIGHT_SUM_TOLERANCE,
    `webtufe_and_weights.json: normalize tuik_2026_weights toplamı 100.00 (±${WEIGHT_SUM_TOLERANCE}) olmalı, bulunan=${tuikNormalizedSum.toFixed(4)}`
  );

  // 1b. Validate optional annual TÜİK weight revisions (`tuik_weights_by_year`)
  if (webtufe.tuik_weights_by_year !== undefined) {
    assert(
      isPlainObject(webtufe.tuik_weights_by_year) && Object.keys(webtufe.tuik_weights_by_year).length >= 1,
      'webtufe_and_weights.json: `tuik_weights_by_year` geçerli yıl->ağırlık nesnesi olmalı'
    );
    for (const [yearKey, yrWeights] of Object.entries(webtufe.tuik_weights_by_year)) {
      assert(
        /^\d{4}$/.test(yearKey) && isPlainObject(yrWeights),
        `webtufe_and_weights.json: geçersiz tuik_weights_by_year anahtarı (${yearKey})`
      );
      const yrCovered = Object.entries(yrWeights).filter(
        ([k, v]) => k !== 'covered_total' && k !== 'excluded_groups' && typeof v === 'number'
      );
      assert(
        yrCovered.length >= 1,
        `webtufe_and_weights.json: tuik_weights_by_year.${yearKey} içinde grup ağırlıkları eksik`
      );
      let yrCoveredSum = 0;
      for (const [k, v] of yrCovered) {
        assert(
          isFiniteNumber(v) && v > 0 && v <= 100,
          `webtufe_and_weights.json: geçersiz tuik_weights_by_year.${yearKey}.${k}=${v}`
        );
        yrCoveredSum += v;
      }
      if (yrWeights.covered_total !== undefined) {
        assert(
          isFiniteNumber(yrWeights.covered_total) &&
            Math.abs(yrCoveredSum - yrWeights.covered_total) <= WEIGHT_SUM_TOLERANCE,
          `webtufe_and_weights.json: tuik_weights_by_year.${yearKey} kapsanan toplam (${yrCoveredSum.toFixed(4)}) != covered_total (${yrWeights.covered_total})`
        );
      }
      const yrExcluded = Array.isArray(yrWeights.excluded_groups) ? yrWeights.excluded_groups : [];
      let yrExcludedSum = 0;
      for (const eg of yrExcluded) {
        assert(
          isPlainObject(eg) && isFiniteNumber(eg.weight) && eg.weight > 0 && eg.weight <= 100,
          `webtufe_and_weights.json: tuik_weights_by_year.${yearKey} geçersiz excluded_groups girdisi`
        );
        yrExcludedSum += eg.weight;
      }
      const yrGrandTotal = yrCoveredSum + yrExcludedSum;
      assert(
        Math.abs(yrGrandTotal - 100) <= WEIGHT_SUM_TOLERANCE,
        `webtufe_and_weights.json: tuik_weights_by_year.${yearKey} toplamı 100.00 (±${WEIGHT_SUM_TOLERANCE}) olmalı, bulunan=${yrGrandTotal.toFixed(4)}`
      );
    }
  }

  if (webtufe.metadata?.prelim_as_of_date !== undefined && webtufe.metadata?.prelim_as_of_date !== null) {
    assert(
      isValidIsoDate(webtufe.metadata.prelim_as_of_date),
      `webtufe_and_weights.json: geçersiz metadata.prelim_as_of_date=${JSON.stringify(webtufe.metadata.prelim_as_of_date)}`
    );
  }

  // 2. Validate student weights (`academic_student_weights.normalized_weights` and optional `student_weights`)
  const academicWeights = webtufe.academic_student_weights?.normalized_weights;
  const directStudentWeights = webtufe.student_weights;
  assert(
    academicWeights || directStudentWeights,
    'webtufe_and_weights.json: `academic_student_weights.normalized_weights` veya `student_weights` eksik'
  );
  const tuikKeys = new Set(tuikCoveredEntries.map(([k]) => k));
  let studentWeightSum = null;

  if (academicWeights) {
    const res = validateWeightMap(
      academicWeights,
      'webtufe_and_weights.json (academic_student_weights.normalized_weights)'
    );
    studentWeightSum = res.sum;
    for (const k of res.keys) {
      assert(
        tuikKeys.has(k),
        `webtufe_and_weights.json: academic_student_weights anahtarı (${k}) tuik_2026_weights içinde yok`
      );
    }
  }
  if (directStudentWeights) {
    const res = validateWeightMap(
      directStudentWeights,
      'webtufe_and_weights.json (student_weights)'
    );
    studentWeightSum = res.sum;
  }

  // 3. Validate webtufe_monthly continuity & finite bounds
  assert(
    Array.isArray(webtufe.webtufe_monthly) && webtufe.webtufe_monthly.length >= 12,
    'webtufe_and_weights.json: `webtufe_monthly` geçersiz veya 12 aydan kısa'
  );

  let prevPeriod = '';
  for (const row of webtufe.webtufe_monthly) {
    assert(
      isPlainObject(row),
      'webtufe_and_weights.json: geçersiz webtufe_monthly satırı'
    );
    assert(
      isValidPeriod(row.period),
      `webtufe_and_weights.json: geçersiz dönem ${JSON.stringify(row.period)}`
    );
    if (prevPeriod) {
      const expected = nextPeriod(prevPeriod);
      assert(
        row.period === expected,
        `webtufe_and_weights.json: webtufe_monthly aylık süreklilik kopuk (${prevPeriod} sonrası ${expected} beklenirken ${row.period} bulundu)`
      );
    }
    prevPeriod = row.period;

    assert(
      isFiniteNumber(row.wt_mom) && row.wt_mom >= -25 && row.wt_mom <= 50,
      `webtufe_and_weights.json: ${row.period} için geçersiz wt_mom=${row.wt_mom} (beklenen [-25, 50])`
    );

    if (row.prelim_as_of_date !== undefined && row.prelim_as_of_date !== null) {
      assert(
        isValidIsoDate(row.prelim_as_of_date),
        `webtufe_and_weights.json: ${row.period}.prelim_as_of_date geçersiz ISO tarih (${row.prelim_as_of_date})`
      );
    }
    for (const [field, val] of Object.entries(row)) {
      if (field === 'period' || field === 'prelim' || field === 'prelim_as_of_date') continue;
      if (val === null || val === undefined) continue;
      assert(
        isFiniteNumber(val),
        `webtufe_and_weights.json: ${row.period}.${field} sonlu sayı olmalı, bulunan=${val}`
      );
      if (field.endsWith('_mom')) {
        assert(
          val >= -25 && val <= 50,
          `webtufe_and_weights.json: ${row.period}.${field}=${val} sınır dışı ([-25, 50])`
        );
      } else if (field.endsWith('_yoy')) {
        assert(
          val >= -50 && val <= 300,
          `webtufe_and_weights.json: ${row.period}.${field}=${val} sınır dışı ([-50, 300])`
        );
      }
    }
  }

  // 4. Validate food subgroups (prefer period-agnostic *_latest keys, fallback to *_dec_2026)
  const foodSubgroups =
    webtufe.webtufe_food_subgroups_latest ?? webtufe.webtufe_food_subgroups_dec_2026;
  validateSubgroupSummaryRows(foodSubgroups, 'food', 10);

  // 5. Validate apparel & alctob subgroups
  for (const cfg of [
    {
      latestMonthlyKey: 'webtufe_apparel_subgroups_monthly_latest',
      latestSummaryKey: 'webtufe_apparel_subgroups_latest',
      monthlyKey: 'webtufe_apparel_subgroups_monthly_dec_2026',
      summaryKey: 'webtufe_apparel_subgroups_dec_2026',
      minCount: 5,
      label: 'apparel',
    },
    {
      latestMonthlyKey: 'webtufe_alctob_subgroups_monthly_latest',
      latestSummaryKey: 'webtufe_alctob_subgroups_latest',
      monthlyKey: 'webtufe_alctob_subgroups_monthly_dec_2026',
      summaryKey: 'webtufe_alctob_subgroups_dec_2026',
      minCount: 4,
      label: 'alctob',
    },
  ]) {
    const monthly = webtufe[cfg.latestMonthlyKey] ?? webtufe[cfg.monthlyKey];
    const summary = webtufe[cfg.latestSummaryKey] ?? webtufe[cfg.summaryKey];
    validateSubgroupMonthlyRows(monthly, cfg.label, cfg.minCount);
    assert(
      Array.isArray(summary) && summary.length === monthly.length,
      `webtufe_and_weights.json: ${cfg.label} subgroup summary array invalid`
    );
    validateSubgroupSummaryRows(summary, cfg.label, cfg.minCount);
  }

  // 6. Validate comms subgroups (all dynamically matched webtufe_comms_subgroups_* keys)
  const commsSummaryKeys = Object.keys(webtufe).filter((k) =>
    /^webtufe_comms_subgroups_(?!monthly_)/.test(k)
  );
  const commsMonthlyKeys = Object.keys(webtufe).filter((k) =>
    /^webtufe_comms_subgroups_monthly_/.test(k)
  );
  assert(
    commsSummaryKeys.length > 0,
    'webtufe_and_weights.json: `webtufe_comms_subgroups_*` bölümü eksik'
  );
  for (const key of commsSummaryKeys) {
    validateSubgroupSummaryRows(webtufe[key], `comms (${key})`, 3);
  }
  for (const key of commsMonthlyKeys) {
    validateSubgroupMonthlyRows(webtufe[key], `comms (${key})`, 3);
    const matchingSummaryKey = key.replace('_monthly_', '_');
    if (Object.hasOwn(webtufe, matchingSummaryKey) && Array.isArray(webtufe[matchingSummaryKey])) {
      assert(
        webtufe[matchingSummaryKey].length === webtufe[key].length,
        `webtufe_and_weights.json: ${key} uzunluğu (${webtufe[key].length}) != ${matchingSummaryKey} (${webtufe[matchingSummaryKey].length})`
      );
    }
  }

  // 7. Validate optional all-13 Web TÜFE main COICOP groups (`webtufe_main_groups_latest`)
  if (webtufe.webtufe_main_groups_latest !== undefined) {
    validateSubgroupMonthlyRows(webtufe.webtufe_main_groups_latest, 'main_groups', 10);
    for (const grp of webtufe.webtufe_main_groups_latest) {
      for (const point of grp.monthly) {
        if (point.yoy !== undefined && point.yoy !== null) {
          assert(
            isFiniteNumber(point.yoy) && point.yoy >= -50 && point.yoy <= 400,
            `webtufe_and_weights.json: invalid main_groups monthly yoy on ${grp.name} (${point.period})`
          );
        }
      }
    }
  }

  return {
    monthCount: webtufe.webtufe_monthly.length,
    latestPeriod: prevPeriod,
    tuikGrandTotal,
    studentWeightSum,
  };
}

function validateSurveyUncertainty(uncertainty, label) {
  assert(isPlainObject(uncertainty), `${label}: geçerli bir nesne bekleniyor`);
  assertExactKeySet(uncertainty, SURVEY_GROUPS, label);

  for (const key of SURVEY_GROUPS) {
    const entry = uncertainty[key];
    assert(isPlainObject(entry), `${label}.${key}: geçerli bir nesne bekleniyor`);
    assert(
      isFiniteNumber(entry.mean) && entry.mean >= 0 && entry.mean <= 100,
      `${label}.${key}: geçersiz mean=${entry.mean}`
    );
    assert(
      isFiniteNumber(entry.median) && entry.median >= 0 && entry.median <= 100,
      `${label}.${key}: geçersiz median=${entry.median}`
    );

    const hasStdDev = Object.hasOwn(entry, 'std_dev');
    const hasSd = Object.hasOwn(entry, 'sd');
    assert(hasStdDev || hasSd, `${label}.${key}: std_dev (veya sd) eksik`);
    if (hasStdDev) {
      assert(
        isFiniteNumber(entry.std_dev) && entry.std_dev >= 0,
        `${label}.${key}: geçersiz std_dev=${entry.std_dev}`
      );
    }
    if (hasSd) {
      assert(
        isFiniteNumber(entry.sd) && entry.sd >= 0,
        `${label}.${key}: geçersiz sd=${entry.sd}`
      );
    }

    assert(
      isFiniteNumber(entry.se) && entry.se >= 0,
      `${label}.${key}: geçersiz se=${entry.se}`
    );
    if (entry.ci95_margin !== undefined) {
      assert(
        isFiniteNumber(entry.ci95_margin) && entry.ci95_margin >= 0,
        `${label}.${key}: geçersiz ci95_margin=${entry.ci95_margin}`
      );
    }
    assert(
      isFiniteNumber(entry.ci95_low) &&
        isFiniteNumber(entry.ci95_high) &&
        entry.ci95_low >= 0 &&
        entry.ci95_low <= entry.mean &&
        entry.mean <= entry.ci95_high &&
        entry.ci95_high <= 100,
      `${label}.${key}: geçersiz CI95 aralığı (0 <= ci95_low=${entry.ci95_low} <= mean=${entry.mean} <= ci95_high=${entry.ci95_high} <= 100)`
    );
  }
}

export function validateSurveyWeights(survey) {
  assert(
    isPlainObject(survey),
    'survey/weights.json: kök nesne geçersiz'
  );
  assert(
    Number.isInteger(survey.schema_version) && survey.schema_version >= 1,
    `survey/weights.json: geçersiz schema_version=${survey.schema_version}`
  );
  assert(
    typeof survey.status === 'string' && VALID_SURVEY_STATUSES.has(survey.status),
    `survey/weights.json: geçersiz status=${JSON.stringify(survey.status)} (geçerli: ${[...VALID_SURVEY_STATUSES].join(', ')})`
  );
  assert(
    Number.isInteger(survey.response_count) && survey.response_count >= 0,
    `survey/weights.json: geçersiz response_count=${survey.response_count}`
  );
  assert(
    Number.isInteger(survey.min_responses) && survey.min_responses >= 1,
    `survey/weights.json: geçersiz min_responses=${survey.min_responses}`
  );

  if (survey.status === 'active') {
    assert(
      survey.response_count >= survey.min_responses,
      `survey/weights.json: status='active' iken response_count (${survey.response_count}) < min_responses (${survey.min_responses})`
    );
    validateWeightMap(survey.weights, 'survey/weights.json (active weights)', {
      allowZero: true,
      expectedKeys: SURVEY_GROUPS,
    });
  } else if (survey.weights !== null && survey.weights !== undefined) {
    validateWeightMap(survey.weights, 'survey/weights.json (weights)', {
      allowZero: true,
      expectedKeys: SURVEY_GROUPS,
    });
  }

  if (survey.preliminary_weights !== null && survey.preliminary_weights !== undefined) {
    validateWeightMap(
      survey.preliminary_weights,
      'survey/weights.json (preliminary_weights)',
      {
        allowZero: true,
        expectedKeys: SURVEY_GROUPS,
      }
    );
  }

  if (survey.uncertainty !== null && survey.uncertainty !== undefined) {
    validateSurveyUncertainty(survey.uncertainty, 'survey/weights.json (uncertainty)');
  }

  return {
    status: survey.status,
    responseCount: survey.response_count,
    minResponses: survey.min_responses,
  };
}

export function validateSurveyResponse(response, label = 'survey response') {
  assert(isPlainObject(response), `${label}: kök nesne geçersiz`);

  // Strict allowlist prevents any unexpected or PII field (e.g. ip, email, name, student_id)
  const unexpectedKeys = Object.keys(response).filter(
    (k) => !ALLOWED_SURVEY_RESPONSE_KEYS.has(k)
  );
  assert(
    unexpectedKeys.length === 0,
    `${label}: izin verilmeyen/PII alan(lar) tespit edildi: ${unexpectedKeys.join(', ')}`
  );

  assert(
    Number.isInteger(response.schema_version) && response.schema_version >= 1,
    `${label}: geçersiz schema_version=${response.schema_version}`
  );
  assert(
    typeof response.id === 'string' && response.id.trim().length > 0,
    `${label}: eksik veya geçersiz id`
  );
  assert(
    isValidIsoTimestamp(response.submitted_at),
    `${label}: geçersiz submitted_at=${JSON.stringify(response.submitted_at)}`
  );
  // total_try is optional on privacy-minimized responses (Issue #4),
  // while still strictly validated when present on legacy responses.
  if (response.total_try !== undefined && response.total_try !== null) {
    assert(
      isFiniteNumber(response.total_try) &&
        response.total_try >= SURVEY_MIN_TOTAL_TRY &&
        response.total_try <= SURVEY_MAX_TOTAL_TRY,
      `${label}: total_try=${response.total_try} aralık dışında ([${SURVEY_MIN_TOTAL_TRY}, ${SURVEY_MAX_TOTAL_TRY}])`
    );
  }

  validateWeightMap(response.shares, `${label} (shares)`, {
    allowZero: true,
    expectedKeys: SURVEY_GROUPS,
    tolerance: SURVEY_SHARE_SUM_TOLERANCE,
  });

  const activeGroups = SURVEY_GROUPS.filter((k) => response.shares[k] > 0).length;
  assert(
    activeGroups >= SURVEY_MIN_ACTIVE_GROUPS,
    `${label}: en az ${SURVEY_MIN_ACTIVE_GROUPS} harcama grubu > 0 olmalı, bulunan=${activeGroups}`
  );

  if (response.demographics !== undefined && response.demographics !== null) {
    assert(
      isPlainObject(response.demographics),
      `${label}: demographics geçerli bir nesne olmalı`
    );
    const badDemoKeys = Object.keys(response.demographics).filter(
      (k) => !ALLOWED_SURVEY_DEMOGRAPHIC_KEYS.has(k)
    );
    assert(
      badDemoKeys.length === 0,
      `${label}: demographics içinde izin verilmeyen/PII alan(lar): ${badDemoKeys.join(', ')}`
    );
    for (const [field, allowedSet] of Object.entries(ALLOWED_DEMOGRAPHIC_ENUMS)) {
      const val = response.demographics[field];
      if (val === undefined || val === null) continue;
      assert(
        typeof val === 'string' && allowedSet.has(val),
        `${label}: geçersiz demographics.${field}=${JSON.stringify(val)}`
      );
    }
  }

  return { id: response.id.trim(), activeGroups };
}

async function collectJsonFilesRecursive(dir) {
  const results = [];
  let entries;
  try {
    entries = await readdir(dir, { withFileTypes: true });
  } catch (err) {
    if (err?.code === 'ENOENT') return null;
    throw err;
  }

  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue;
    const fullPath = join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await collectJsonFilesRecursive(fullPath);
      if (nested) results.push(...nested);
    } else if (entry.isFile() && entry.name.endsWith('.json')) {
      results.push(fullPath);
    }
  }

  results.sort();
  return results;
}

export async function validateSurveyResponsesDir(responsesDir) {
  const files = await collectJsonFilesRecursive(responsesDir);
  if (files === null) {
    return { fileCount: 0, uniqueIds: 0 };
  }

  const seenIds = new Set();
  for (const filePath of files) {
    const label = relative(responsesDir, filePath) || filePath;
    let parsed;
    try {
      const raw = await readFile(filePath, 'utf8');
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new Error(`survey/responses/${label}: bozuk JSON (${err?.message || String(err)})`);
    }
    const { id } = validateSurveyResponse(parsed, `survey/responses/${label}`);
    assert(
      !seenIds.has(id),
      `survey/responses/${label}: yinelenen yanıt id (${id})`
    );
    seenIds.add(id);
  }

  return { fileCount: files.length, uniqueIds: seenIds.size };
}

export function validateQuarantineAnomalies(
  quarantine,
  label = 'quarantine_anomalies.json'
) {
  assert(isPlainObject(quarantine), `${label}: kök nesne geçersiz`);
  assert(
    Number.isInteger(quarantine.schema_version) && quarantine.schema_version >= 1,
    `${label}: geçersiz schema_version=${quarantine.schema_version}`
  );
  if (quarantine.last_updated_utc !== null && quarantine.last_updated_utc !== undefined) {
    assert(
      isValidIsoTimestamp(quarantine.last_updated_utc),
      `${label}: geçersiz last_updated_utc=${JSON.stringify(quarantine.last_updated_utc)}`
    );
  }
  assert(
    Array.isArray(quarantine.anomalies),
    `${label}: 'anomalies' dizisi bulunamadı`
  );

  let pendingCount = 0;
  for (const entry of quarantine.anomalies) {
    assert(isPlainObject(entry), `${label}: geçersiz anomali kaydı`);
    assert(
      isValidIsoDate(entry.date),
      `${label}: geçersiz tarih ${JSON.stringify(entry.date)}`
    );
    assert(
      typeof entry.itemId === 'string' && entry.itemId.trim().length > 0,
      `${label}: eksik veya geçersiz itemId`
    );
    const nextPrice = entry.nextPrice !== undefined ? entry.nextPrice : entry.price;
    assert(
      isFiniteNumber(nextPrice) && nextPrice > 0,
      `${label}: geçersiz nextPrice=${nextPrice} (${entry.itemId} @ ${entry.date})`
    );
    if (entry.prevPrice !== null && entry.prevPrice !== undefined) {
      assert(
        isFiniteNumber(entry.prevPrice) && entry.prevPrice > 0,
        `${label}: geçersiz prevPrice=${entry.prevPrice} (${entry.itemId} @ ${entry.date})`
      );
    }
    if (entry.ratio !== null && entry.ratio !== undefined) {
      assert(
        isFiniteNumber(entry.ratio) && entry.ratio > 0,
        `${label}: geçersiz ratio=${entry.ratio} (${entry.itemId} @ ${entry.date})`
      );
    }
    if (entry.kind !== null && entry.kind !== undefined) {
      assert(
        typeof entry.kind === 'string' && VALID_QUARANTINE_KINDS.has(entry.kind),
        `${label}: geçersiz kind=${JSON.stringify(entry.kind)} (${entry.itemId} @ ${entry.date})`
      );
    }
    assert(
      typeof entry.status === 'string' && VALID_QUARANTINE_STATUSES.has(entry.status),
      `${label}: geçersiz status=${JSON.stringify(entry.status)} (${entry.itemId} @ ${entry.date})`
    );
    if (entry.detected_at_utc !== null && entry.detected_at_utc !== undefined) {
      assert(
        isValidIsoTimestamp(entry.detected_at_utc),
        `${label}: geçersiz detected_at_utc=${JSON.stringify(entry.detected_at_utc)}`
      );
    }
    if (entry.status === 'pending_review') {
      pendingCount += 1;
    }
  }

  return { anomalyCount: quarantine.anomalies.length, pendingCount };
}

export function parseCliArgs(argv) {
  let strictFreshness = false;
  let healthReportPath = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--strict-freshness') {
      strictFreshness = true;
    } else if (arg === '--health-report-json' && argv[i + 1]) {
      healthReportPath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    }
  }
  return { strictFreshness, healthReportPath };
}

async function main() {
  const { strictFreshness, healthReportPath } = parseCliArgs(process.argv.slice(2));
  const snapshots = await readJson('data/automated_snapshots.json');
  const snapStats = validateSnapshots(snapshots, { strictFreshness });

  const archiveStats = await validateSnapshotArchiveDir(
    resolve(REPO_ROOT, 'data/snapshot_archive')
  );

  const prices = await readJson('data/prices.json');
  const priceStats = validatePrices(prices);
  const mappingStats = validateSnapshotMappingReferences(prices, SNAPSHOT_MAPPINGS);

  const webtufe = await readJson('data/webtufe_and_weights.json');
  const wtStats = validateWebTufeAndWeights(webtufe);

  const survey = await readJson('data/survey/weights.json', { optional: true });
  const surveyStats = survey ? validateSurveyWeights(survey) : null;

  const surveyResponsesStats = await validateSurveyResponsesDir(
    resolve(REPO_ROOT, 'data/survey/responses')
  );

  const quarantine = await readJson('data/quarantine_anomalies.json', { optional: true });
  const quarantineStats = quarantine ? validateQuarantineAnomalies(quarantine) : null;

  for (const warning of snapStats.warnings) {
    console.warn(`[validate_data] WARNING: ${warning}`);
  }

  if (healthReportPath) {
    await mkdir(dirname(healthReportPath), { recursive: true });
    const healthPayload = {
      generated_at_utc: new Date().toISOString(),
      strict_freshness: strictFreshness,
      run_count: snapStats.runCount,
      latest_date: snapStats.latestDate,
      last_healthy_date: snapStats.lastHealthyDate,
      age_days: snapStats.ageDays,
      latest_run_all_failed: snapStats.latestRunAllFailed,
      warnings: snapStats.warnings,
      alerts: snapStats.alerts,
      source_health: snapStats.sourceHealth,
    };
    await writeFile(healthReportPath, `${JSON.stringify(healthPayload, null, 2)}\n`, 'utf8');
  }

  const extras = [];
  if (surveyStats) {
    extras.push(
      `survey=${surveyStats.status} (${surveyStats.responseCount}/${surveyStats.minResponses})`
    );
  }
  if (surveyResponsesStats.fileCount > 0) {
    extras.push(`survey_responses=${surveyResponsesStats.fileCount}`);
  }
  if (archiveStats.fileCount > 0) {
    extras.push(`archive=${archiveStats.fileCount} files/${archiveStats.runCount} runs`);
  }
  if (quarantineStats) {
    extras.push(
      `quarantine=${quarantineStats.anomalyCount} (${quarantineStats.pendingCount} pending)`
    );
  }
  extras.push(`mappings=${mappingStats.checkedCount}`);

  console.log(
    `[validate_data] OK — snapshots=${snapStats.runCount} runs (latest: ${snapStats.latestDate}, age=${snapStats.ageDays}d), prices=${priceStats.itemCount} items / ${priceStats.obsCount} observations, webtufe=${wtStats.monthCount} continuous months (latest: ${wtStats.latestPeriod}, tuik_sum=${wtStats.tuikGrandTotal.toFixed(2)}, student_sum=${wtStats.studentWeightSum.toFixed(2)}), ${extras.join(', ')}`
  );
}

const isCliEntry =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
  main().catch((err) => {
    console.error('[validate_data] FAILED:', err.message);
    process.exitCode = 1;
  });
}
