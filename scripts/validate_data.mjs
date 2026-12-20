#!/usr/bin/env node
/**
 * Hacettepe Price Index — Dataset Integrity Validator
 *
 * Validates `data/automated_snapshots.json`, `data/prices.json`, and
 * `data/webtufe_and_weights.json` before committing or deploying.
 * Zero external dependencies (Node.js 20+).
 */

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-\d{2}$/;

async function readJson(relPath) {
  const fullPath = resolve(REPO_ROOT, relPath);
  const raw = await readFile(fullPath, 'utf8');
  return JSON.parse(raw);
}

function assert(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function main() {
  const snapshots = await readJson('data/automated_snapshots.json');
  assert(snapshots && Array.isArray(snapshots.runs), 'automated_snapshots.json: `runs` must be an array');
  for (const run of snapshots.runs) {
    assert(typeof run.date === 'string' && DATE_RE.test(run.date), `automated_snapshots.json: invalid run date ${run.date}`);
    assert(run.sources && typeof run.sources === 'object', `automated_snapshots.json: missing sources on ${run.date}`);

    const osym = run.sources.osym_fees;
    if (osym) {
      assert(typeof osym.status === 'string', `automated_snapshots.json: osym_fees status missing on ${run.date}`);
      if (osym.status === 'ok') {
        assert(Array.isArray(osym.data?.guides) && osym.data.guides.length > 0, `automated_snapshots.json: osym_fees guides missing on ${run.date}`);
        assert(Array.isArray(osym.data?.verified_fee_registry) && osym.data.verified_fee_registry.length >= 6, `automated_snapshots.json: osym_fees registry incomplete on ${run.date}`);
      }
    }

    const sksdbPage = run.sources.hacettepe_sksdb?.data?.pages?.atletik_ucretleri;
    if (sksdbPage && sksdbPage.http_status === 200) {
      assert(Array.isArray(sksdbPage.tariff_tables) && sksdbPage.tariff_tables.length > 0, `automated_snapshots.json: atletik tariff tables missing on ${run.date}`);
    }

    const subgroupMonthly = run.sources.webtufe?.data?.subgroup_monthly_series;
    if (subgroupMonthly) {
      assert(Array.isArray(subgroupMonthly.apparel) && subgroupMonthly.apparel.length >= 5, `automated_snapshots.json: apparel subgroup series missing on ${run.date}`);
      assert(Array.isArray(subgroupMonthly.alctob) && subgroupMonthly.alctob.length >= 4, `automated_snapshots.json: alctob subgroup series missing on ${run.date}`);
    }
  }

  const prices = await readJson('data/prices.json');
  assert(prices && prices.categories && typeof prices.categories === 'object', 'prices.json: `categories` missing');

  let itemCount = 0;
  let obsCount = 0;
  const seenItemIds = new Set();

  for (const [catKey, cat] of Object.entries(prices.categories)) {
    if (!Array.isArray(cat.items)) continue;
    for (const item of cat.items) {
      assert(typeof item.id === 'string' && item.id.length > 0, `prices.json: missing item.id in ${catKey}`);
      assert(!seenItemIds.has(item.id), `prices.json: duplicate item.id ${item.id}`);
      seenItemIds.add(item.id);
      assert(Array.isArray(item.observations) && item.observations.length > 0, `prices.json: empty observations on ${item.id}`);

      itemCount += 1;
      let prevDate = '';
      for (const obs of item.observations) {
        assert(typeof obs.date === 'string' && DATE_RE.test(obs.date), `prices.json: invalid date ${obs.date} on ${item.id}`);
        assert(typeof obs.price === 'number' && Number.isFinite(obs.price) && obs.price > 0, `prices.json: invalid price ${obs.price} on ${item.id} @ ${obs.date}`);
        assert(obs.date >= prevDate, `prices.json: unsorted observations on ${item.id} (${obs.date} < ${prevDate})`);
        prevDate = obs.date;
        obsCount += 1;
      }
    }
  }

  assert(
    prices.categories.osym_sinav_ucretleri?.items?.length >= 6,
    'prices.json: osym_sinav_ucretleri category must contain 6 verified fee series'
  );

  const webtufe = await readJson('data/webtufe_and_weights.json');
  assert(webtufe && Array.isArray(webtufe.webtufe_monthly) && webtufe.webtufe_monthly.length >= 12, 'webtufe_and_weights.json: `webtufe_monthly` invalid');

  let prevPeriod = '';
  for (const row of webtufe.webtufe_monthly) {
    assert(typeof row.period === 'string' && PERIOD_RE.test(row.period), `webtufe_and_weights.json: invalid period ${row.period}`);
    assert(row.period > prevPeriod, `webtufe_and_weights.json: duplicate or unsorted period ${row.period}`);
    prevPeriod = row.period;
    assert(typeof row.wt_mom === 'number' && Number.isFinite(row.wt_mom), `webtufe_and_weights.json: invalid wt_mom on ${row.period}`);
  }
  assert(
    Array.isArray(webtufe.webtufe_food_subgroups_dec_2026) && webtufe.webtufe_food_subgroups_dec_2026.length >= 10,
    'webtufe_and_weights.json: food subgroups array invalid'
  );

  for (const cfg of [
    { monthlyKey: 'webtufe_apparel_subgroups_monthly_dec_2026', summaryKey: 'webtufe_apparel_subgroups_dec_2026', minCount: 5, label: 'apparel' },
    { monthlyKey: 'webtufe_alctob_subgroups_monthly_dec_2026', summaryKey: 'webtufe_alctob_subgroups_dec_2026', minCount: 4, label: 'alctob' },
  ]) {
    const monthly = webtufe[cfg.monthlyKey];
    const summary = webtufe[cfg.summaryKey];
    assert(Array.isArray(monthly) && monthly.length >= cfg.minCount, `webtufe_and_weights.json: ${cfg.label} subgroup monthly array invalid`);
    assert(Array.isArray(summary) && summary.length === monthly.length, `webtufe_and_weights.json: ${cfg.label} subgroup summary array invalid`);
    for (const subgroup of monthly) {
      assert(typeof subgroup.name === 'string' && subgroup.name.length > 0, `webtufe_and_weights.json: ${cfg.label} subgroup missing name`);
      assert(typeof subgroup.weight === 'number' && Number.isFinite(subgroup.weight) && subgroup.weight > 0, `webtufe_and_weights.json: invalid ${cfg.label} weight on ${subgroup.name}`);
      assert(typeof subgroup.mom === 'number' && Number.isFinite(subgroup.mom), `webtufe_and_weights.json: invalid ${cfg.label} mom on ${subgroup.name}`);
      assert(typeof subgroup.yoy === 'number' && Number.isFinite(subgroup.yoy), `webtufe_and_weights.json: invalid ${cfg.label} yoy on ${subgroup.name}`);
      assert(Array.isArray(subgroup.monthly) && subgroup.monthly.length >= 2, `webtufe_and_weights.json: ${cfg.label} monthly history invalid on ${subgroup.name}`);
      let prevSubPeriod = '';
      for (const point of subgroup.monthly) {
        assert(typeof point.period === 'string' && PERIOD_RE.test(point.period), `webtufe_and_weights.json: invalid ${cfg.label} subgroup period on ${subgroup.name}`);
        assert(point.period > prevSubPeriod, `webtufe_and_weights.json: unsorted ${cfg.label} subgroup months on ${subgroup.name}`);
        assert(typeof point.mom === 'number' && Number.isFinite(point.mom), `webtufe_and_weights.json: invalid ${cfg.label} subgroup monthly mom on ${subgroup.name}`);
        prevSubPeriod = point.period;
      }
    }
    for (const row of summary) {
      assert(typeof row.name === 'string' && row.name.length > 0, `webtufe_and_weights.json: ${cfg.label} summary missing name`);
      assert(typeof row.weight === 'number' && Number.isFinite(row.weight) && row.weight > 0, `webtufe_and_weights.json: invalid ${cfg.label} summary weight on ${row.name}`);
    }
  }

  console.log(
    `[validate_data] OK — snapshots=${snapshots.runs.length} runs, prices=${itemCount} items / ${obsCount} observations, webtufe=${webtufe.webtufe_monthly.length} months (latest: ${prevPeriod})`
  );
}

main().catch((err) => {
  console.error('[validate_data] FAILED:', err.message);
  process.exitCode = 1;
});
