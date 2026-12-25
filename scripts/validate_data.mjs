#!/usr/bin/env node
/**
 * Hacettepe Price Index — Dataset Integrity Validator (CI Gate)
 *
 * Validates:
 *   - `data/automated_snapshots.json` (schema, dates, source integrity, freshness)
 *   - `data/prices.json` (unique IDs, sorted dates, finite positive prices, confidence enum)
 *   - `data/webtufe_and_weights.json` (weight sums 100.00 ±0.02, monthly continuity, finite bounds)
 *   - `data/survey/weights.json` (optional: schema & active weight sum 100.00 ±0.02)
 *
 * Zero external dependencies (Node.js 20+).
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-\d{2}$/;

export const WEIGHT_SUM_TOLERANCE = 0.02;
export const SNAPSHOT_STALE_DAYS = 14;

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

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

function isFiniteNumber(v) {
  return typeof v === 'number' && Number.isFinite(v);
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

function validateWeightMap(weightsObj, label, { allowZero = false } = {}) {
  assert(
    weightsObj && typeof weightsObj === 'object' && !Array.isArray(weightsObj),
    `${label}: geçerli bir ağırlık nesnesi bekleniyor`
  );
  const entries = Object.entries(weightsObj);
  assert(entries.length > 0, `${label}: boş ağırlık nesnesi`);

  let sum = 0;
  for (const [key, val] of entries) {
    assert(
      isFiniteNumber(val) && (allowZero ? val >= 0 : val > 0) && val <= 100,
      `${label}: geçersiz ağırlık değeri (${key}=${val})`
    );
    sum += val;
  }

  assert(
    Math.abs(sum - 100) <= WEIGHT_SUM_TOLERANCE,
    `${label}: ağırlık toplamı 100.00 (±${WEIGHT_SUM_TOLERANCE}) olmalı, bulunan=${sum.toFixed(4)}`
  );
  return { sum, keys: entries.map(([k]) => k) };
}

export function validateSnapshots(snapshots, { now = new Date() } = {}) {
  assert(
    snapshots && typeof snapshots === 'object' && Array.isArray(snapshots.runs),
    'automated_snapshots.json: `runs` dizisi bulunamadı'
  );
  assert(snapshots.runs.length > 0, 'automated_snapshots.json: `runs` dizisi boş');

  const warnings = [];
  let prevDate = '';

  for (const run of snapshots.runs) {
    assert(
      run && typeof run === 'object',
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

    assert(
      run.sources && typeof run.sources === 'object' && !Array.isArray(run.sources),
      `automated_snapshots.json: ${run.date} için sources nesnesi eksik`
    );

    const osym = run.sources.osym_fees;
    if (osym) {
      assert(
        typeof osym.status === 'string',
        `automated_snapshots.json: osym_fees status missing on ${run.date}`
      );
      if (osym.status === 'ok') {
        assert(
          Array.isArray(osym.data?.guides) && osym.data.guides.length > 0,
          `automated_snapshots.json: osym_fees guides missing on ${run.date}`
        );
        assert(
          (Array.isArray(osym.data?.verified_fee_registry) &&
            osym.data.verified_fee_registry.length >= 6) ||
            (Number.isInteger(osym.data?.registry_item_count) &&
              osym.data.registry_item_count >= 6),
          `automated_snapshots.json: osym_fees registry incomplete on ${run.date}`
        );
      }
    }

    const sksdbPage = run.sources.hacettepe_sksdb?.data?.pages?.atletik_ucretleri;
    if (sksdbPage && sksdbPage.http_status === 200) {
      assert(
        Array.isArray(sksdbPage.tariff_tables) && sksdbPage.tariff_tables.length > 0,
        `automated_snapshots.json: atletik tariff tables missing on ${run.date}`
      );
    }

    const subgroupMonthly = run.sources.webtufe?.data?.subgroup_monthly_series;
    if (subgroupMonthly) {
      assert(
        Array.isArray(subgroupMonthly.apparel) && subgroupMonthly.apparel.length >= 5,
        `automated_snapshots.json: apparel subgroup series missing on ${run.date}`
      );
      assert(
        Array.isArray(subgroupMonthly.alctob) && subgroupMonthly.alctob.length >= 4,
        `automated_snapshots.json: alctob subgroup series missing on ${run.date}`
      );
    }
  }

  const latestDate = prevDate;
  const latestMs = Date.parse(`${latestDate}T00:00:00Z`);
  const nowUtcMidnightMs = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate()
  );
  const ageDays = Math.floor((nowUtcMidnightMs - latestMs) / 86_400_000);
  if (ageDays > SNAPSHOT_STALE_DAYS) {
    warnings.push(
      `automated_snapshots.json: son çalıştırma (${latestDate}) ${ageDays} gün eski (eşik: >${SNAPSHOT_STALE_DAYS} gün)`
    );
  }

  return { runCount: snapshots.runs.length, latestDate, ageDays, warnings };
}

export function validatePrices(prices) {
  assert(
    prices &&
      typeof prices === 'object' &&
      prices.categories &&
      typeof prices.categories === 'object' &&
      !Array.isArray(prices.categories),
    'prices.json: `categories` nesnesi eksik'
  );

  let itemCount = 0;
  let obsCount = 0;
  const seenItemIds = new Set();

  for (const [catKey, cat] of Object.entries(prices.categories)) {
    if (!Array.isArray(cat?.items)) continue;
    for (const item of cat.items) {
      assert(
        typeof item?.id === 'string' && item.id.trim().length > 0,
        `prices.json: ${catKey} içinde eksik item.id`
      );
      assert(!seenItemIds.has(item.id), `prices.json: yinelenen item.id (${item.id})`);
      seenItemIds.add(item.id);
      assert(
        Array.isArray(item.observations) && item.observations.length > 0,
        `prices.json: ${item.id} için observations boş`
      );

      itemCount += 1;
      let prevDate = '';
      for (const obs of item.observations) {
        assert(
          obs && typeof obs === 'object',
          `prices.json: ${item.id} içinde geçersiz gözlem nesnesi`
        );
        assert(
          isValidIsoDate(obs.date),
          `prices.json: geçersiz tarih ${JSON.stringify(obs.date)} (${item.id})`
        );
        assert(
          obs.date > prevDate,
          `prices.json: sıralı olmayan veya yinelenen tarih (${item.id}: ${obs.date} <= ${prevDate})`
        );
        assert(
          isFiniteNumber(obs.price) && obs.price > 0,
          `prices.json: geçersiz fiyat ${obs.price} (${item.id} @ ${obs.date})`
        );
        if (obs.priceMin !== undefined) {
          assert(
            isFiniteNumber(obs.priceMin) && obs.priceMin > 0,
            `prices.json: geçersiz priceMin ${obs.priceMin} (${item.id} @ ${obs.date})`
          );
        }
        if (obs.priceMax !== undefined) {
          assert(
            isFiniteNumber(obs.priceMax) && obs.priceMax > 0,
            `prices.json: geçersiz priceMax ${obs.priceMax} (${item.id} @ ${obs.date})`
          );
        }
        if (obs.priceMin !== undefined && obs.priceMax !== undefined) {
          assert(
            obs.priceMin <= obs.priceMax,
            `prices.json: priceMin > priceMax (${item.id} @ ${obs.date})`
          );
        }
        assert(
          typeof obs.confidence === 'string' && VALID_CONFIDENCE_LEVELS.has(obs.confidence),
          `prices.json: geçersiz confidence=${JSON.stringify(obs.confidence)} (${item.id} @ ${obs.date}); geçerli değerler: ${[...VALID_CONFIDENCE_LEVELS].join(', ')}`
        );

        prevDate = obs.date;
        obsCount += 1;
      }
    }
  }

  assert(
    prices.categories.osym_sinav_ucretleri?.items?.length >= 6,
    'prices.json: osym_sinav_ucretleri kategorisi en az 6 doğrulanmış seri içermeli'
  );

  return { itemCount, obsCount };
}

export function validateWebTufeAndWeights(webtufe) {
  assert(
    webtufe && typeof webtufe === 'object',
    'webtufe_and_weights.json: kök nesne geçersiz'
  );

  // 1. Validate TUIK 2026 weights (covered + excluded = 100.00 ± 0.02, normalized covered = 100.00 ± 0.02)
  const tuik = webtufe.tuik_2026_weights;
  assert(
    tuik && typeof tuik === 'object' && !Array.isArray(tuik),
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
      eg && typeof eg === 'object' && isFiniteNumber(eg.weight) && eg.weight > 0 && eg.weight <= 100,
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
      row && typeof row === 'object',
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

    for (const [field, val] of Object.entries(row)) {
      if (field === 'period' || field === 'prelim') continue;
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

  // 4. Validate food / apparel / alctob subgroups (prefer period-agnostic *_latest keys, fallback to *_dec_2026)
  const foodSubgroups =
    webtufe.webtufe_food_subgroups_latest ?? webtufe.webtufe_food_subgroups_dec_2026;
  assert(
    Array.isArray(foodSubgroups) && foodSubgroups.length >= 10,
    'webtufe_and_weights.json: food subgroups array invalid'
  );
  for (const row of foodSubgroups) {
    assert(
      typeof row?.name === 'string' && row.name.length > 0,
      'webtufe_and_weights.json: food subgroup missing name'
    );
    assert(
      isFiniteNumber(row.weight) && row.weight > 0 && row.weight <= 100,
      `webtufe_and_weights.json: invalid food subgroup weight on ${row.name}`
    );
    assert(
      isFiniteNumber(row.mom) && row.mom >= -25 && row.mom <= 50,
      `webtufe_and_weights.json: invalid food subgroup mom on ${row.name}`
    );
    assert(
      isFiniteNumber(row.yoy) && row.yoy >= -50 && row.yoy <= 400,
      `webtufe_and_weights.json: invalid food subgroup yoy on ${row.name}`
    );
  }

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
    assert(
      Array.isArray(monthly) && monthly.length >= cfg.minCount,
      `webtufe_and_weights.json: ${cfg.label} subgroup monthly array invalid`
    );
    assert(
      Array.isArray(summary) && summary.length === monthly.length,
      `webtufe_and_weights.json: ${cfg.label} subgroup summary array invalid`
    );
    for (const subgroup of monthly) {
      assert(
        typeof subgroup.name === 'string' && subgroup.name.length > 0,
        `webtufe_and_weights.json: ${cfg.label} subgroup missing name`
      );
      assert(
        isFiniteNumber(subgroup.weight) && subgroup.weight > 0 && subgroup.weight <= 100,
        `webtufe_and_weights.json: invalid ${cfg.label} weight on ${subgroup.name}`
      );
      assert(
        isFiniteNumber(subgroup.mom) && subgroup.mom >= -25 && subgroup.mom <= 50,
        `webtufe_and_weights.json: invalid ${cfg.label} mom on ${subgroup.name}`
      );
      assert(
        isFiniteNumber(subgroup.yoy) && subgroup.yoy >= -50 && subgroup.yoy <= 400,
        `webtufe_and_weights.json: invalid ${cfg.label} yoy on ${subgroup.name}`
      );
      assert(
        Array.isArray(subgroup.monthly) && subgroup.monthly.length >= 2,
        `webtufe_and_weights.json: ${cfg.label} monthly history invalid on ${subgroup.name}`
      );
      let prevSubPeriod = '';
      for (const point of subgroup.monthly) {
        assert(
          isValidPeriod(point.period),
          `webtufe_and_weights.json: invalid ${cfg.label} subgroup period on ${subgroup.name}`
        );
        assert(
          point.period > prevSubPeriod,
          `webtufe_and_weights.json: unsorted ${cfg.label} subgroup months on ${subgroup.name}`
        );
        assert(
          isFiniteNumber(point.mom) && point.mom >= -25 && point.mom <= 50,
          `webtufe_and_weights.json: invalid ${cfg.label} subgroup monthly mom on ${subgroup.name}`
        );
        prevSubPeriod = point.period;
      }
    }
    for (const row of summary) {
      assert(
        typeof row.name === 'string' && row.name.length > 0,
        `webtufe_and_weights.json: ${cfg.label} summary missing name`
      );
      assert(
        isFiniteNumber(row.weight) && row.weight > 0 && row.weight <= 100,
        `webtufe_and_weights.json: invalid ${cfg.label} summary weight on ${row.name}`
      );
    }
  }

  return {
    monthCount: webtufe.webtufe_monthly.length,
    latestPeriod: prevPeriod,
    tuikGrandTotal,
    studentWeightSum,
  };
}

export function validateSurveyWeights(survey) {
  assert(
    survey && typeof survey === 'object' && !Array.isArray(survey),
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
    });
  } else if (survey.weights !== null && survey.weights !== undefined) {
    validateWeightMap(survey.weights, 'survey/weights.json (weights)', {
      allowZero: true,
    });
  }

  return {
    status: survey.status,
    responseCount: survey.response_count,
    minResponses: survey.min_responses,
  };
}

async function main() {
  const snapshots = await readJson('data/automated_snapshots.json');
  const snapStats = validateSnapshots(snapshots);

  const prices = await readJson('data/prices.json');
  const priceStats = validatePrices(prices);

  const webtufe = await readJson('data/webtufe_and_weights.json');
  const wtStats = validateWebTufeAndWeights(webtufe);

  const survey = await readJson('data/survey/weights.json', { optional: true });
  const surveyStats = survey ? validateSurveyWeights(survey) : null;

  for (const warning of snapStats.warnings) {
    console.warn(`[validate_data] WARNING: ${warning}`);
  }

  const surveyInfo = surveyStats
    ? `, survey=${surveyStats.status} (${surveyStats.responseCount}/${surveyStats.minResponses})`
    : '';
  console.log(
    `[validate_data] OK — snapshots=${snapStats.runCount} runs (latest: ${snapStats.latestDate}, age=${snapStats.ageDays}d), prices=${priceStats.itemCount} items / ${priceStats.obsCount} observations, webtufe=${wtStats.monthCount} continuous months (latest: ${wtStats.latestPeriod}, tuik_sum=${wtStats.tuikGrandTotal.toFixed(2)}, student_sum=${wtStats.studentWeightSum.toFixed(2)})${surveyInfo}`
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
