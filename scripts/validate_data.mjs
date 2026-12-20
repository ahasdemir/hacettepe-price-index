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

  console.log(
    `[validate_data] OK — snapshots=${snapshots.runs.length} runs, prices=${itemCount} items / ${obsCount} observations, webtufe=${webtufe.webtufe_monthly.length} months (latest: ${prevPeriod})`
  );
}

main().catch((err) => {
  console.error('[validate_data] FAILED:', err.message);
  process.exitCode = 1;
});
