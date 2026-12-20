#!/usr/bin/env node
/**
 * Hacettepe Price Index — Autonomous Snapshot -> Production Datasets Sync
 *
 * Reads scheduled web snapshots from `data/automated_snapshots.json` and:
 *   1. Merges verified, validated item observations into `data/prices.json`
 *      (Atatepe Cafe 9 series, Çatı Açık Büfe 2 series, ŞOK Market 13 series).
 *   2. Merges verified Web TÜFE RSC monthly series, TÜİK headline updates, and
 *      top food subgroups into `data/webtufe_and_weights.json`.
 *   3. Detects Hacettepe SKSDB / Atletik official PDF tariff changes compared
 *      to the previous run for automated alerting.
 *
 * Design principles:
 * - Zero external dependencies (Node.js 20+ built-ins only).
 * - Strict idempotency: re-running on identical snapshots produces zero changes.
 * - Preserves manually curated observations, historical TÜİK columns, and notes.
 * - Anti-bloat policy: records immediately on any price change, plus at most
 *   one confirmation checkpoint per new calendar month when unchanged
 *   (override with `--changes-only`).
 * - Sanity bounds & single-step anomaly guard (>2.5x or <0.4x) prevent
 *   malformed scrapes from corrupting production JSON files.
 *
 * Usage:
 *   node scripts/sync_snapshots_to_prices.mjs
 *   node scripts/sync_snapshots_to_prices.mjs --dry-run
 *   node scripts/sync_snapshots_to_prices.mjs --changes-only
 *   node scripts/sync_snapshots_to_prices.mjs --report-json /tmp/sync-report.json
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DEFAULT_SNAPSHOTS_PATH = resolve(REPO_ROOT, 'data', 'automated_snapshots.json');
const DEFAULT_PRICES_PATH = resolve(REPO_ROOT, 'data', 'prices.json');
const DEFAULT_WEBTUFE_PATH = resolve(REPO_ROOT, 'data', 'webtufe_and_weights.json');

const AUTOMATED_NOTE_PREFIX = 'Otomatik anlık görüntü';
const PRICE_EPSILON = 0.01;
const PCT_EPSILON = 0.005;
const MAX_SINGLE_STEP_RATIO = 2.5;
const MIN_SINGLE_STEP_RATIO = 0.4;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const PERIOD_RE = /^\d{4}-\d{2}$/;

function round2(value) {
  return Math.round(value * 100) / 100;
}

function formatTry(value) {
  return Number.isInteger(value)
    ? String(value)
    : value.toFixed(2).replace('.', ',');
}

function formatPctDelta(prevPrice, nextPrice) {
  if (!prevPrice || prevPrice <= 0) return '';
  const pct = ((nextPrice - prevPrice) / prevPrice) * 100;
  const sign = pct > 0 ? '+' : '';
  return `${sign}%${pct.toFixed(2).replace('.', ',')}`;
}

function isValidNumber(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isFinitePct(value, min = -50, max = 300) {
  return typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;
}

function normalizeText(value) {
  return String(value || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, ' ')
    .trim();
}

function findSokProductPrice(sokSource, itemId, fallbackMatcher, excludeRe = null) {
  if (!sokSource || sokSource.status !== 'ok') return null;

  const direct = sokSource.data?.tracked_items?.[itemId];
  if (direct && isValidNumber(direct.price_try)) {
    return {
      price: direct.price_try,
      detail: direct.name || itemId,
      sourceUrl: direct.url || 'sokmarket.com.tr',
    };
  }

  const products = sokSource.data?.sampled_products;
  if (!Array.isArray(products) || products.length === 0) return null;

  for (const product of products) {
    const name = normalizeText(product?.name);
    if (!name || !fallbackMatcher.test(name)) continue;
    if (excludeRe && excludeRe.test(name)) continue;
    const price = product?.price_try;
    if (isValidNumber(price)) {
      return {
        price,
        detail: product.name,
        sourceUrl: product.url || 'sokmarket.com.tr',
      };
    }
  }
  return null;
}

/**
 * Explicit, audited mappings from `automated_snapshots.json` sources to
 * canonical item IDs inside `data/prices.json`.
 */
export const SNAPSHOT_MAPPINGS = [
  // -------------------------------------------------------------------------
  // Atatepe Cafe (FineDine QR Menu — weight-based per-kg rates)
  // -------------------------------------------------------------------------
  {
    sourceKey: 'atatepe_cafe',
    sourceLabel: 'Atatepe Cafe FineDine QR',
    categoryKey: 'kampus_yeme_icme',
    itemId: 'atatepe_ev_yemegi_kg',
    minPrice: 100,
    maxPrice: 10_000,
    extract(run) {
      const src = run.sources?.atatepe_cafe;
      if (!src || src.status !== 'ok') return null;
      const summary = src.data?.per_kg_summary;
      if (!summary || (summary.ev_yemegi_gram_samples ?? 0) < 5) return null;
      const price = summary.ev_yemegi_acik_bufe_kg_try;
      if (!isValidNumber(price)) return null;
      return {
        price,
        detail: `${summary.ev_yemegi_gram_samples} gramajlı örnek medyanı`,
      };
    },
  },
  {
    sourceKey: 'atatepe_cafe',
    sourceLabel: 'Atatepe Cafe FineDine QR',
    categoryKey: 'kampus_yeme_icme',
    itemId: 'atatepe_meze_kg',
    minPrice: 100,
    maxPrice: 10_000,
    extract(run) {
      const src = run.sources?.atatepe_cafe;
      if (!src || src.status !== 'ok') return null;
      const summary = src.data?.per_kg_summary;
      if (!summary || (summary.meze_gram_samples ?? 0) < 5) return null;
      const price = summary.meze_zeytinyagli_kg_try;
      if (!isValidNumber(price)) return null;
      return {
        price,
        detail: `${summary.meze_gram_samples} gramajlı örnek medyanı`,
      };
    },
  },
  {
    sourceKey: 'atatepe_cafe',
    sourceLabel: 'Atatepe Cafe FineDine QR',
    categoryKey: 'kampus_yeme_icme',
    itemId: 'atatepe_izgara_tavuk_kg',
    minPrice: 100,
    maxPrice: 10_000,
    extract(run) {
      const src = run.sources?.atatepe_cafe;
      if (!src || src.status !== 'ok') return null;
      const tier = src.data?.per_kg_summary?.izgara_tavuk_gogus_max_tier;
      if (!tier || (tier.grams ?? 0) < 300) return null;
      const price = tier.per_kg_try;
      if (!isValidNumber(price)) return null;
      return {
        price,
        detail: `${tier.grams} g = ${formatTry(tier.price_try)} TL bazlı`,
      };
    },
  },

  // -------------------------------------------------------------------------
  // Atatepe Cafe (FineDine QR Menu — tracked single dishes & drinks)
  // -------------------------------------------------------------------------
  ...[
    { trackedKey: 'pilav_ustu_tavuk', itemId: 'atatepe_pilav_ustu_tavuk', minPrice: 30, maxPrice: 3_000 },
    { trackedKey: 'hacettepe_crossfit_menu', itemId: 'atatepe_crossfit_menu', minPrice: 50, maxPrice: 4_000 },
    { trackedKey: 'atatepe_hamburger', itemId: 'atatepe_hamburger', minPrice: 50, maxPrice: 4_000 },
    { trackedKey: 'margarita_pizza', itemId: 'atatepe_margarita_pizza', minPrice: 50, maxPrice: 4_000 },
    { trackedKey: 'kasarli_tost', itemId: 'atatepe_kasarli_tost', minPrice: 20, maxPrice: 2_000 },
    { trackedKey: 'costa_filtre_kahve', itemId: 'atatepe_costa_filtre_kahve', minPrice: 20, maxPrice: 2_000 },
  ].map(({ trackedKey, itemId, minPrice, maxPrice }) => ({
    sourceKey: 'atatepe_cafe',
    sourceLabel: 'Atatepe Cafe FineDine QR',
    categoryKey: 'kampus_yeme_icme',
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      const src = run.sources?.atatepe_cafe;
      if (!src || src.status !== 'ok') return null;
      const item = src.data?.tracked_items?.[trackedKey];
      if (!item || !isValidNumber(item.price_try)) return null;
      return {
        price: item.price_try,
        detail: item.name || trackedKey,
      };
    },
  })),

  // -------------------------------------------------------------------------
  // Çatı Açık Büfe — Hacettepe / Parlar (caticafe.com/hacettepe/)
  // -------------------------------------------------------------------------
  {
    sourceKey: 'cati_acik_bufe',
    sourceLabel: 'Çatı Açık Büfe (caticafe.com/hacettepe)',
    categoryKey: 'kampus_yeme_icme',
    itemId: 'parlar_cati_acik_bufe_yemek',
    minPrice: 15,
    maxPrice: 500,
    extract(run) {
      const src = run.sources?.cati_acik_bufe;
      if (!src || src.status !== 'ok') return null;
      const price = src.data?.meal_100g_try;
      if (!isValidNumber(price)) return null;
      return { price, detail: '100 g açık büfe yemek' };
    },
  },
  {
    sourceKey: 'cati_acik_bufe',
    sourceLabel: 'Çatı Açık Büfe (caticafe.com/hacettepe)',
    categoryKey: 'kampus_yeme_icme',
    itemId: 'parlar_cati_acik_bufe_brunch',
    minPrice: 15,
    maxPrice: 500,
    extract(run) {
      const src = run.sources?.cati_acik_bufe;
      if (!src || src.status !== 'ok') return null;
      const price = src.data?.brunch_100g_try;
      if (!isValidNumber(price)) return null;
      return { price, detail: '100 g açık büfe kahvaltı/brunch' };
    },
  },

  // -------------------------------------------------------------------------
  // ŞOK Market (sokmarket.com.tr — 13 tracked student staple SKUs)
  // -------------------------------------------------------------------------
  ...[
    { itemId: 'sok_evin_aycicek_1l', re: /evin.*ay[çc]i[çc]ek.*1\s*(?:l|lt|litre)/i, minPrice: 20, maxPrice: 1_500 },
    { itemId: 'sok_evin_aycicek_5l', re: /evin.*ay[çc]i[çc]ek.*5\s*(?:l|lt|litre)/i, minPrice: 80, maxPrice: 5_000 },
    { itemId: 'sok_deren_harman_cay_1kg', re: /deren.*harman.*(?:1\s*kg|1000\s*g)/i, minPrice: 40, maxPrice: 2_500 },
    { itemId: 'sok_deren_rize_cay_1kg', re: /deren.*rize.*(?:1\s*kg|1000\s*g)/i, minPrice: 40, maxPrice: 2_500 },
    {
      itemId: 'sok_piyale_makarna_500g',
      re: /piyale.*(?:burgu|spagetti|boncuk|kelebek|fiyonk|y[üu]ks[üu]k|ince\s+uzun|makarna).*500\s*g/i,
      excludeRe: /sos|mac&cheese|haz[ıi]r|bulyon/i,
      minPrice: 5,
      maxPrice: 500,
    },
    { itemId: 'sok_mis_bakraclik_sut_1l', re: /mis.*bakra[çc]l[ıi]k.*s[üu]t.*1\s*(?:l|lt)/i, minPrice: 15, maxPrice: 800 },
    { itemId: 'sok_mis_uht_yarim_yagli_sut_1l', re: /mis.*yar[ıi]m\s+ya[ğg]l[ıi].*1\s*(?:l|lt)/i, minPrice: 10, maxPrice: 800 },
    { itemId: 'sok_mis_uht_tam_yagli_sut_1l', re: /mis.*uht.*(?:tam\s+ya[ğg]l[ıi]|%3[.,]1).*1\s*(?:l|lt)/i, minPrice: 10, maxPrice: 800 },
    {
      itemId: 'sok_anadolu_pilavlik_bulgur_1kg',
      re: /anadolu\s+mutfa[ğg][ıi].*pilavl[ıi]k\s+bulgur.*(?:1\s*kg|1000\s*g)/i,
      excludeRe: /esmer|iri/i,
      minPrice: 10,
      maxPrice: 800,
    },
    { itemId: 'sok_anadolu_osmancik_pirinc_1kg', re: /anadolu\s+mutfa[ğg][ıi].*osmanc[ıi]k\s+pirin[çc].*(?:1\s*kg|1000\s*g)/i, minPrice: 15, maxPrice: 1_200 },
    { itemId: 'sok_anadolu_kirmizi_mercimek_1kg', re: /anadolu\s+mutfa[ğg][ıi].*k[ıi]rm[ıi]z[ıi]\s+mercimek.*(?:1\s*kg|1000\s*g)/i, minPrice: 10, maxPrice: 1_000 },
    { itemId: 'sok_yumurta_15_l', re: /anadolu\s+[çc]iftli[ğg]i.*yumurta.*15/i, minPrice: 20, maxPrice: 1_200 },
    { itemId: 'sok_yumurta_30_m', re: /anadolu\s+[çc]iftli[ğg]i.*yumurta.*30/i, minPrice: 35, maxPrice: 2_000 },
  ].map(({ itemId, re, excludeRe, minPrice, maxPrice }) => ({
    sourceKey: 'sok_market',
    sourceLabel: 'ŞOK Market (sokmarket.com.tr)',
    categoryKey: 'sok_market',
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      return findSokProductPrice(run.sources?.sok_market, itemId, re, excludeRe);
    },
  })),
];

function buildNote(mapping, extracted, prevObs, isMonthlyConfirmation) {
  const base = `${AUTOMATED_NOTE_PREFIX} (${mapping.sourceLabel})`;
  if (isMonthlyConfirmation) {
    return extracted.detail
      ? `${base}: aylık fiyat teyidi (sabit · ${extracted.detail})`
      : `${base}: aylık fiyat teyidi (sabit)`;
  }
  if (prevObs && isValidNumber(prevObs.price) && Math.abs(extracted.price - prevObs.price) >= PRICE_EPSILON) {
    const delta = formatPctDelta(prevObs.price, extracted.price);
    const suffix = extracted.detail ? ` · ${extracted.detail}` : '';
    return `${base}: ${formatTry(prevObs.price)} TL -> ${formatTry(extracted.price)} TL (${delta})${suffix}`;
  }
  return extracted.detail ? `${base}: ${extracted.detail}` : base;
}

function updateCoverageEnd(coverage, latestMonth) {
  if (typeof coverage !== 'string' || !PERIOD_RE.test(latestMonth)) return coverage;
  const match = coverage.match(/^(\d{4}-\d{2})\s+to\s+(\d{4}-\d{2})$/);
  if (!match) return coverage;
  const [, startMonth, endMonth] = match;
  if (latestMonth > endMonth) {
    return `${startMonth} to ${latestMonth}`;
  }
  return coverage;
}

/**
 * Pure sync function for `data/prices.json`:
 * Returns `{ updatedPrices, changed, report }`. Does not mutate inputs.
 */
export function syncSnapshotsToPrices(
  snapshotsDoc,
  pricesDoc,
  {
    monthlyCheckpoints = true,
    allowAnomalies = false,
  } = {}
) {
  if (!snapshotsDoc || !Array.isArray(snapshotsDoc.runs)) {
    throw new Error('Invalid snapshots document: expected `{ runs: [] }`.');
  }
  if (!pricesDoc || typeof pricesDoc !== 'object' || !pricesDoc.categories) {
    throw new Error('Invalid prices document: expected `{ categories: {} }`.');
  }

  const updatedPrices = structuredClone(pricesDoc);

  const itemLookup = new Map();
  for (const [categoryKey, category] of Object.entries(updatedPrices.categories)) {
    if (!Array.isArray(category?.items)) continue;
    for (const item of category.items) {
      if (item?.id) {
        itemLookup.set(`${categoryKey}.${item.id}`, item);
      }
    }
  }

  const validRuns = [...snapshotsDoc.runs]
    .filter((r) => r && typeof r.date === 'string' && DATE_RE.test(r.date))
    .sort((a, b) => a.date.localeCompare(b.date));

  const report = {
    runs_scanned: validRuns.length,
    latest_snapshot_date: validRuns.length > 0 ? validRuns[validRuns.length - 1].date : null,
    inserted: [],
    updated: [],
    skipped_same_date: 0,
    skipped_unchanged_same_month: 0,
    skipped_changes_only: 0,
    skipped_missing_source: 0,
    manual_conflicts: [],
    anomalies: [],
    missing_targets: [],
  };

  const missingTargetsSeen = new Set();

  for (const run of validRuns) {
    const runDate = run.date;
    const runMonth = runDate.slice(0, 7);

    for (const mapping of SNAPSHOT_MAPPINGS) {
      const targetKey = `${mapping.categoryKey}.${mapping.itemId}`;
      const targetItem = itemLookup.get(targetKey);
      if (!targetItem) {
        if (!missingTargetsSeen.has(targetKey)) {
          missingTargetsSeen.add(targetKey);
          report.missing_targets.push(targetKey);
        }
        continue;
      }

      const extracted = mapping.extract(run);
      if (!extracted || !isValidNumber(extracted.price)) {
        report.skipped_missing_source += 1;
        continue;
      }

      const price = round2(extracted.price);
      if (price < mapping.minPrice || price > mapping.maxPrice) {
        report.anomalies.push({
          date: runDate,
          itemId: mapping.itemId,
          price,
          reason: `Out of configured bounds [${mapping.minPrice}, ${mapping.maxPrice}]`,
        });
        continue;
      }

      if (!Array.isArray(targetItem.observations)) {
        targetItem.observations = [];
      }
      targetItem.observations.sort((a, b) => String(a.date).localeCompare(String(b.date)));

      const sameDateObs = targetItem.observations.find((o) => o.date === runDate);
      const prevObs = [...targetItem.observations]
        .reverse()
        .find((o) => typeof o.date === 'string' && o.date < runDate);

      if (sameDateObs) {
        if (Math.abs(sameDateObs.price - price) < PRICE_EPSILON) {
          report.skipped_same_date += 1;
          continue;
        }
        const isAutomatedObs =
          typeof sameDateObs.note === 'string' && sameDateObs.note.startsWith(AUTOMATED_NOTE_PREFIX);
        if (!isAutomatedObs) {
          report.manual_conflicts.push({
            date: runDate,
            itemId: mapping.itemId,
            existingPrice: sameDateObs.price,
            snapshotPrice: price,
          });
          continue;
        }

        if (!allowAnomalies && prevObs && isValidNumber(prevObs.price)) {
          const ratio = price / prevObs.price;
          if (ratio > MAX_SINGLE_STEP_RATIO || ratio < MIN_SINGLE_STEP_RATIO) {
            report.anomalies.push({
              date: runDate,
              itemId: mapping.itemId,
              prevPrice: prevObs.price,
              price,
              reason: `Single-step jump ratio ${ratio.toFixed(2)}x outside [${MIN_SINGLE_STEP_RATIO}x, ${MAX_SINGLE_STEP_RATIO}x]`,
            });
            continue;
          }
        }

        const oldPrice = sameDateObs.price;
        const isUnchangedFromPrev = prevObs && Math.abs(price - prevObs.price) < PRICE_EPSILON;
        sameDateObs.price = price;
        sameDateObs.note = buildNote(mapping, { ...extracted, price }, prevObs, Boolean(isUnchangedFromPrev));
        report.updated.push({
          date: runDate,
          itemId: mapping.itemId,
          oldPrice,
          newPrice: price,
        });
        continue;
      }

      if (!allowAnomalies && prevObs && isValidNumber(prevObs.price)) {
        const ratio = price / prevObs.price;
        if (ratio > MAX_SINGLE_STEP_RATIO || ratio < MIN_SINGLE_STEP_RATIO) {
          report.anomalies.push({
            date: runDate,
            itemId: mapping.itemId,
            prevPrice: prevObs.price,
            price,
            reason: `Single-step jump ratio ${ratio.toFixed(2)}x outside [${MIN_SINGLE_STEP_RATIO}x, ${MAX_SINGLE_STEP_RATIO}x]`,
          });
          continue;
        }
      }

      const priceChanged = !prevObs || Math.abs(price - prevObs.price) >= PRICE_EPSILON;

      if (!priceChanged) {
        if (!monthlyCheckpoints) {
          report.skipped_changes_only += 1;
          continue;
        }
        const prevMonth = prevObs.date.slice(0, 7);
        if (runMonth <= prevMonth) {
          report.skipped_unchanged_same_month += 1;
          continue;
        }
      }

      const newObs = {
        date: runDate,
        price,
        confidence: 'verified',
        note: buildNote(mapping, { ...extracted, price }, prevObs, !priceChanged),
      };
      if (extracted.sourceUrl) {
        newObs.source = extracted.sourceUrl;
      }

      targetItem.observations.push(newObs);
      targetItem.observations.sort((a, b) => String(a.date).localeCompare(String(b.date)));

      report.inserted.push({
        date: runDate,
        itemId: mapping.itemId,
        prevPrice: prevObs?.price ?? null,
        price,
        kind: priceChanged ? 'price_change' : 'monthly_checkpoint',
      });
    }
  }

  const changed = report.inserted.length > 0 || report.updated.length > 0;

  if (changed && updatedPrices.metadata && typeof updatedPrices.metadata === 'object') {
    const latestAppliedDate = [
      ...report.inserted.map((x) => x.date),
      ...report.updated.map((x) => x.date),
    ]
      .sort()
      .at(-1);

    if (latestAppliedDate) {
      if (
        !updatedPrices.metadata.generated_at ||
        latestAppliedDate > String(updatedPrices.metadata.generated_at)
      ) {
        updatedPrices.metadata.generated_at = latestAppliedDate;
      }
      updatedPrices.metadata.coverage = updateCoverageEnd(
        updatedPrices.metadata.coverage,
        latestAppliedDate.slice(0, 7)
      );
    }
  }

  return { updatedPrices, changed, report };
}

/**
 * Pure sync function for `data/webtufe_and_weights.json`:
 * Merges structured RSC Web TÜFE monthly series + TÜİK benchmark + top food subgroups.
 */
export function syncSnapshotsToWebTufe(snapshotsDoc, webtufeDoc) {
  if (!snapshotsDoc || !Array.isArray(snapshotsDoc.runs)) {
    throw new Error('Invalid snapshots document: expected `{ runs: [] }`.');
  }
  if (!webtufeDoc || typeof webtufeDoc !== 'object' || !Array.isArray(webtufeDoc.webtufe_monthly)) {
    throw new Error('Invalid webtufe_and_weights document: expected `{ webtufe_monthly: [] }`.');
  }

  const report = {
    source_run_date: null,
    periods_added: [],
    periods_updated: [],
    food_subgroups_updated: false,
    skipped_reason: null,
  };

  // Pick the most recent run that succeeded via structured Next.js RSC JSON
  const structuredRuns = [...snapshotsDoc.runs]
    .filter(
      (r) =>
        r &&
        typeof r.date === 'string' &&
        DATE_RE.test(r.date) &&
        r.sources?.webtufe?.status === 'ok' &&
        r.sources?.webtufe?.data?.parser_mode === 'next_rsc_json' &&
        Array.isArray(r.sources?.webtufe?.data?.monthly_series) &&
        r.sources.webtufe.data.monthly_series.length > 0
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (structuredRuns.length === 0) {
    report.skipped_reason = 'No structured Next.js RSC Web TÜFE snapshot found yet';
    return { updatedWebTufe: webtufeDoc, changed: false, report };
  }

  const latestRun = structuredRuns[structuredRuns.length - 1];
  const wtData = latestRun.sources.webtufe.data;
  report.source_run_date = latestRun.date;

  const updatedWebTufe = structuredClone(webtufeDoc);
  const byPeriod = new Map(updatedWebTufe.webtufe_monthly.map((row) => [row.period, row]));
  const latestSeriesPeriod = wtData.monthly_series[wtData.monthly_series.length - 1]?.period ?? null;
  const runMonth = latestRun.date.slice(0, 7);

  const wtNumericFields = [
    'wt_mom',
    'wt_yoy',
    'food_wt_mom',
    'food_wt_yoy',
    'apparel_wt_mom',
    'apparel_wt_yoy',
    'comms_wt_mom',
    'comms_wt_yoy',
    'alctob_wt_mom',
    'alctob_wt_yoy',
  ];

  const isFieldValid = (field, val) => {
    if (val === null || val === undefined) return false;
    return field.endsWith('_mom')
      ? isFinitePct(val, -20, 40)
      : isFinitePct(val, -20, 250);
  };

  for (const incoming of wtData.monthly_series) {
    if (!incoming || !PERIOD_RE.test(incoming.period)) continue;
    // Skip pre-series anchor period (e.g. 2025-12 is already present; don't add older than 2025-02)
    if (incoming.period < '2025-02') continue;
    if (!isFieldValid('wt_mom', incoming.wt_mom)) continue;

    const existing = byPeriod.get(incoming.period);
    if (!existing) {
      const newRow = {
        period: incoming.period,
        tuik_mom: isFieldValid('tuik_mom', incoming.tuik_mom) ? round2(incoming.tuik_mom) : null,
        wt_mom: round2(incoming.wt_mom),
        tuik_yoy: isFieldValid('tuik_yoy', incoming.tuik_yoy) ? round2(incoming.tuik_yoy) : null,
        wt_yoy: isFieldValid('wt_yoy', incoming.wt_yoy) ? round2(incoming.wt_yoy) : null,
        food_tuik_mom: null,
        food_tuik_yoy: null,
        food_wt_mom: isFieldValid('food_wt_mom', incoming.food_wt_mom) ? round2(incoming.food_wt_mom) : null,
        food_wt_yoy: isFieldValid('food_wt_yoy', incoming.food_wt_yoy) ? round2(incoming.food_wt_yoy) : null,
        apparel_wt_mom: isFieldValid('apparel_wt_mom', incoming.apparel_wt_mom) ? round2(incoming.apparel_wt_mom) : null,
        apparel_wt_yoy: isFieldValid('apparel_wt_yoy', incoming.apparel_wt_yoy) ? round2(incoming.apparel_wt_yoy) : null,
        apparel_tuik_yoy: null,
        comms_wt_mom: isFieldValid('comms_wt_mom', incoming.comms_wt_mom) ? round2(incoming.comms_wt_mom) : null,
        comms_wt_yoy: isFieldValid('comms_wt_yoy', incoming.comms_wt_yoy) ? round2(incoming.comms_wt_yoy) : null,
        comms_tuik_yoy: null,
        alctob_wt_mom: isFieldValid('alctob_wt_mom', incoming.alctob_wt_mom) ? round2(incoming.alctob_wt_mom) : null,
        alctob_wt_yoy: isFieldValid('alctob_wt_yoy', incoming.alctob_wt_yoy) ? round2(incoming.alctob_wt_yoy) : null,
        alctob_tuik_yoy: null,
      };
      if (incoming.prelim || (incoming.period === runMonth && newRow.tuik_mom === null)) {
        newRow.prelim = true;
      }
      updatedWebTufe.webtufe_monthly.push(newRow);
      byPeriod.set(newRow.period, newRow);
      report.periods_added.push(newRow.period);
      continue;
    }

    // Existing period: update live/preliminary month values + backfill newly released TÜİK figures
    let rowChanged = false;
    const isMutableMonth =
      Boolean(existing.prelim) ||
      incoming.period === latestSeriesPeriod ||
      incoming.period === runMonth;

    for (const field of wtNumericFields) {
      if (!isFieldValid(field, incoming[field])) continue;
      const nextVal = round2(incoming[field]);
      const curVal = existing[field];
      const shouldWrite = curVal === null || curVal === undefined || isMutableMonth;
      if (shouldWrite && (curVal === null || curVal === undefined || Math.abs(curVal - nextVal) >= PCT_EPSILON)) {
        existing[field] = nextVal;
        rowChanged = true;
      }
    }

    // Backfill official TÜİK headline figures as soon as Web TÜFE publishes them
    for (const tuikField of ['tuik_mom', 'tuik_yoy']) {
      if (
        (existing[tuikField] === null || existing[tuikField] === undefined) &&
        isFieldValid(tuikField, incoming[tuikField])
      ) {
        existing[tuikField] = round2(incoming[tuikField]);
        rowChanged = true;
      }
    }

    // Clear `prelim` flag once official TÜİK monthly figure is released or month has closed
    if (existing.prelim && (existing.tuik_mom !== null || incoming.period < runMonth)) {
      delete existing.prelim;
      rowChanged = true;
    }

    if (rowChanged) {
      report.periods_updated.push(incoming.period);
    }
  }

  updatedWebTufe.webtufe_monthly.sort((a, b) => a.period.localeCompare(b.period));

  // Refresh latest food subgroups table if structured food_subgroups are present
  if (Array.isArray(wtData.food_subgroups) && wtData.food_subgroups.length >= 10) {
    const cleanedSubgroups = wtData.food_subgroups
      .filter(
        (s) =>
          s &&
          typeof s.name === 'string' &&
          typeof s.weight === 'number' &&
          typeof s.mom === 'number' &&
          typeof s.yoy === 'number'
      )
      .map((s) => ({
        name: s.name,
        weight: round2(s.weight),
        mom: round2(s.mom),
        yoy: round2(s.yoy),
        yoy_contrib: typeof s.yoy_contrib === 'number' ? round2(s.yoy_contrib) : 0,
      }));

    if (cleanedSubgroups.length >= 10) {
      const prevJson = JSON.stringify(updatedWebTufe.webtufe_food_subgroups_dec_2026 || []);
      const nextJson = JSON.stringify(cleanedSubgroups);
      if (prevJson !== nextJson) {
        updatedWebTufe.webtufe_food_subgroups_dec_2026 = cleanedSubgroups;
        report.food_subgroups_updated = true;
      }
    }
  }

  const changed =
    report.periods_added.length > 0 ||
    report.periods_updated.length > 0 ||
    report.food_subgroups_updated;

  if (changed && updatedWebTufe.metadata && typeof updatedWebTufe.metadata === 'object') {
    updatedWebTufe.metadata.fetched_at = latestRun.date;
    if (latestSeriesPeriod) {
      updatedWebTufe.metadata.latest_webtufe_period = latestSeriesPeriod;
    }
  }

  return { updatedWebTufe, changed, report };
}

/**
 * Compares the two most recent `hacettepe_sksdb` snapshots to detect new or
 * modified official university tariff PDFs (dormitories, Atletik, etc.).
 */
export function detectTariffAlerts(snapshotsDoc) {
  if (!snapshotsDoc || !Array.isArray(snapshotsDoc.runs)) return [];
  const sksdbRuns = [...snapshotsDoc.runs]
    .filter((r) => r?.sources?.hacettepe_sksdb?.status === 'ok')
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));

  if (sksdbRuns.length < 2) return [];

  const prev = sksdbRuns[sksdbRuns.length - 2];
  const curr = sksdbRuns[sksdbRuns.length - 1];
  const alerts = [];

  const collectPdfs = (run) => {
    const pages = run.sources.hacettepe_sksdb.data?.pages || {};
    const list = [];
    for (const [pageKey, page] of Object.entries(pages)) {
      for (const pdf of page?.pdf_links || []) {
        if (pdf?.url) list.push({ pageKey, url: pdf.url, text: pdf.text || null });
      }
    }
    return list;
  };

  const prevPdfUrls = new Set(collectPdfs(prev).map((p) => p.url));
  for (const pdf of collectPdfs(curr)) {
    if (!prevPdfUrls.has(pdf.url)) {
      alerts.push({
        type: 'new_pdf_link',
        date: curr.date,
        page: pdf.pageKey,
        url: pdf.url,
        label: pdf.text,
      });
    }
  }

  const prevMetaByUrl = new Map(
    (prev.sources.hacettepe_sksdb.data?.pdf_metadata || []).map((m) => [m.url, m])
  );
  for (const meta of curr.sources.hacettepe_sksdb.data?.pdf_metadata || []) {
    const oldMeta = prevMetaByUrl.get(meta.url);
    if (!oldMeta) continue;
    const changes = [];
    if (meta.last_modified && oldMeta.last_modified && meta.last_modified !== oldMeta.last_modified) {
      changes.push(`last_modified: ${oldMeta.last_modified} -> ${meta.last_modified}`);
    }
    if (meta.etag && oldMeta.etag && meta.etag !== oldMeta.etag) {
      changes.push(`etag: ${oldMeta.etag} -> ${meta.etag}`);
    }
    if (
      typeof meta.content_length === 'number' &&
      typeof oldMeta.content_length === 'number' &&
      meta.content_length !== oldMeta.content_length
    ) {
      changes.push(`size: ${oldMeta.content_length} -> ${meta.content_length} bytes`);
    }
    if (changes.length > 0) {
      alerts.push({
        type: 'modified_pdf',
        date: curr.date,
        url: meta.url,
        label: meta.text || null,
        changes,
      });
    }
  }

  return alerts;
}

/**
 * Formats `prices.json` matching the repository's existing convention:
 * 2-space indentation everywhere, with each observation entry rendered on a
 * single compact line (`{ "date": "...", ... }`) for clean git diffs.
 */
export function formatPricesJson(value, indent = 0, parentKey = null) {
  const pad = ' '.repeat(indent);
  const childPad = ' '.repeat(indent + 2);

  if (Array.isArray(value)) {
    if (value.length === 0) return '[]';
    if (parentKey === 'observations') {
      const lines = value.map((obs) => {
        const props = Object.entries(obs).map(
          ([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`
        );
        return `${childPad}{ ${props.join(', ')} }`;
      });
      return `[\n${lines.join(',\n')}\n${pad}]`;
    }
    const lines = value.map((el) => `${childPad}${formatPricesJson(el, indent + 2, null)}`);
    return `[\n${lines.join(',\n')}\n${pad}]`;
  }

  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value);
    if (entries.length === 0) return '{}';
    const lines = entries.map(
      ([k, v]) => `${childPad}${JSON.stringify(k)}: ${formatPricesJson(v, indent + 2, k)}`
    );
    return `{\n${lines.join(',\n')}\n${pad}}`;
  }

  return JSON.stringify(value);
}

function parseCliArgs(argv) {
  let dryRun = false;
  let monthlyCheckpoints = true;
  let allowAnomalies = false;
  let skipWebTufe = false;
  let snapshotsPath = DEFAULT_SNAPSHOTS_PATH;
  let pricesPath = DEFAULT_PRICES_PATH;
  let webtufePath = DEFAULT_WEBTUFE_PATH;
  let reportJsonPath = null;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--changes-only') {
      monthlyCheckpoints = false;
    } else if (arg === '--allow-anomalies') {
      allowAnomalies = true;
    } else if (arg === '--skip-webtufe') {
      skipWebTufe = true;
    } else if (arg === '--snapshots' && argv[i + 1]) {
      snapshotsPath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    } else if (arg === '--prices' && argv[i + 1]) {
      pricesPath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    } else if (arg === '--webtufe' && argv[i + 1]) {
      webtufePath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    } else if (arg === '--report-json' && argv[i + 1]) {
      reportJsonPath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    }
  }

  return {
    dryRun,
    monthlyCheckpoints,
    allowAnomalies,
    skipWebTufe,
    snapshotsPath,
    pricesPath,
    webtufePath,
    reportJsonPath,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));

  const [snapshotsRaw, pricesRaw, webtufeRaw] = await Promise.all([
    readFile(args.snapshotsPath, 'utf8'),
    readFile(args.pricesPath, 'utf8'),
    args.skipWebTufe ? Promise.resolve(null) : readFile(args.webtufePath, 'utf8'),
  ]);

  const snapshotsDoc = JSON.parse(snapshotsRaw);
  const pricesDoc = JSON.parse(pricesRaw);
  const webtufeDoc = webtufeRaw ? JSON.parse(webtufeRaw) : null;

  const pricesResult = syncSnapshotsToPrices(snapshotsDoc, pricesDoc, {
    monthlyCheckpoints: args.monthlyCheckpoints,
    allowAnomalies: args.allowAnomalies,
  });

  const webtufeResult = webtufeDoc
    ? syncSnapshotsToWebTufe(snapshotsDoc, webtufeDoc)
    : { updatedWebTufe: null, changed: false, report: { skipped_reason: '--skip-webtufe' } };

  const tariffAlerts = detectTariffAlerts(snapshotsDoc);

  const pr = pricesResult.report;
  const wr = webtufeResult.report;

  console.log(
    `[sync_prices] Scanned ${pr.runs_scanned} snapshot run(s) (latest: ${pr.latest_snapshot_date ?? 'none'})${args.dryRun ? ' [DRY RUN]' : ''}`
  );
  console.log(
    `[sync_prices] prices.json: inserted=${pr.inserted.length}, updated=${pr.updated.length}, skipped_same_date=${pr.skipped_same_date}, skipped_unchanged_same_month=${pr.skipped_unchanged_same_month}, anomalies=${pr.anomalies.length}, manual_conflicts=${pr.manual_conflicts.length}`
  );

  for (const ins of pr.inserted) {
    const delta =
      ins.prevPrice !== null && ins.kind === 'price_change'
        ? ` (from ${ins.prevPrice} TL, ${formatPctDelta(ins.prevPrice, ins.price)})`
        : '';
    console.log(`  + [${ins.kind}] ${ins.date} ${ins.itemId}: ${ins.price} TL${delta}`);
  }
  for (const upd of pr.updated) {
    console.log(`  ~ [updated] ${upd.date} ${upd.itemId}: ${upd.oldPrice} -> ${upd.newPrice} TL`);
  }
  for (const anom of pr.anomalies) {
    console.warn(`  ! [anomaly skipped] ${anom.date} ${anom.itemId}: ${anom.price} TL — ${anom.reason}`);
  }
  for (const conf of pr.manual_conflicts) {
    console.warn(
      `  ! [manual conflict preserved] ${conf.date} ${conf.itemId}: prices.json=${conf.existingPrice} TL vs snapshot=${conf.snapshotPrice} TL`
    );
  }
  if (pr.missing_targets.length > 0) {
    console.warn(`  ! [missing targets in prices.json] ${pr.missing_targets.join(', ')}`);
  }

  if (webtufeDoc) {
    if (wr.skipped_reason) {
      console.log(`[sync_prices] webtufe_and_weights.json: skipped (${wr.skipped_reason})`);
    } else {
      console.log(
        `[sync_prices] webtufe_and_weights.json (run ${wr.source_run_date}): added=[${wr.periods_added.join(', ')}], updated=[${wr.periods_updated.join(', ')}], food_subgroups_updated=${wr.food_subgroups_updated}`
      );
    }
  }

  if (tariffAlerts.length > 0) {
    console.log(`[sync_prices] Official SKSDB/Atletik PDF tariff alerts detected: ${tariffAlerts.length}`);
    for (const a of tariffAlerts) {
      console.log(`  * [${a.type}] ${a.url}${a.changes ? ` (${a.changes.join('; ')})` : ''}`);
    }
  }

  const combinedReport = {
    generated_at_utc: new Date().toISOString(),
    dry_run: args.dryRun,
    prices_changed: pricesResult.changed,
    webtufe_changed: webtufeResult.changed,
    site_data_changed: pricesResult.changed || webtufeResult.changed,
    prices: pr,
    webtufe: wr,
    tariff_alerts: tariffAlerts,
  };

  if (args.reportJsonPath) {
    await mkdir(dirname(args.reportJsonPath), { recursive: true });
    await writeFile(args.reportJsonPath, `${JSON.stringify(combinedReport, null, 2)}\n`, 'utf8');
  }

  if (!pricesResult.changed && !webtufeResult.changed) {
    console.log('[sync_prices] No production dataset changes needed.');
    return;
  }

  if (pricesResult.changed) {
    const formattedPrices = `${formatPricesJson(pricesResult.updatedPrices)}\n`;
    JSON.parse(formattedPrices);
    if (!args.dryRun) {
      await writeFile(args.pricesPath, formattedPrices, 'utf8');
      console.log(`[sync_prices] Updated ${args.pricesPath}`);
    }
  }

  if (webtufeResult.changed) {
    const formattedWebTufe = `${JSON.stringify(webtufeResult.updatedWebTufe, null, 2)}\n`;
    JSON.parse(formattedWebTufe);
    if (!args.dryRun) {
      await writeFile(args.webtufePath, formattedWebTufe, 'utf8');
      console.log(`[sync_prices] Updated ${args.webtufePath}`);
    }
  }

  if (args.dryRun) {
    console.log('[sync_prices] Dry run complete. No files modified.');
  }
}

const isCliEntry =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
  main().catch((err) => {
    console.error('[sync_prices] Fatal error:', err);
    process.exitCode = 1;
  });
}
