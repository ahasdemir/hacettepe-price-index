#!/usr/bin/env node
/**
 * Hacettepe Price Index — Autonomous Snapshot -> Production Datasets Sync
 *
 * Reads scheduled web snapshots from `data/automated_snapshots.json` and:
 *   1. Merges verified, validated item observations into `data/prices.json`
 *      (Atatepe Cafe 9 series, Çatı Açık Büfe 2 series, ŞOK Market 24 series [20 gıda + 4 hijyen], OfisGross 3 series).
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

import { readFile } from 'node:fs/promises';
import { copyFileSync, mkdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  MARKETFIYATI_BASKET_SPECS,
  OFISGROSS_TRACKED_SPECS,
  OSYM_FEE_REGISTRY,
  SOK_TRACKED_SPECS,
} from './lib/tracked_specs.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');

const DEFAULT_SNAPSHOTS_PATH = resolve(REPO_ROOT, 'data', 'automated_snapshots.json');
const DEFAULT_PRICES_PATH = resolve(REPO_ROOT, 'data', 'prices.json');
const DEFAULT_WEBTUFE_PATH = resolve(REPO_ROOT, 'data', 'webtufe_and_weights.json');
const DEFAULT_QUARANTINE_PATH = resolve(REPO_ROOT, 'data', 'quarantine_anomalies.json');

export function writeTextAtomic(filePath, content, { backup = true } = {}) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = resolve(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`);

  try {
    writeFileSync(tmpPath, content, 'utf8');
    if (backup) {
      try {
        copyFileSync(filePath, `${filePath}.bak`);
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
      }
    }
    renameSync(tmpPath, filePath);
    if (backup) {
      try {
        unlinkSync(`${filePath}.bak`);
      } catch {
        // Backup file may not exist
      }
    }
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Temp file may not have been created
    }
    throw new Error(`Atomik yazma başarısız (${filePath}): ${err?.message || String(err)}`);
  }
}

export function writeJsonAtomic(filePath, data, { backup = true } = {}) {
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  JSON.parse(payload);
  writeTextAtomic(filePath, payload, { backup });
}

export async function readJsonStrict(filePath, label = filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (err) {
    throw new Error(`${label} okunamadı (${filePath}): ${err?.message || String(err)}`);
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `${label} bozuk JSON (${filePath}): ${err?.message || String(err)}. İşlem veri kaybını önlemek için durduruldu.`
    );
  }
}

function createInitialQuarantineStore() {
  return {
    schema_version: 1,
    project: 'hacettepe-price-index',
    description: 'Single-step ([0.4x, 2.5x]) veya sınır dışı fiyat anomalileri için karantina deposu.',
    last_updated_utc: null,
    anomalies: [],
  };
}

export async function loadQuarantineStore(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (err) {
    if (err?.code === 'ENOENT') return createInitialQuarantineStore();
    throw new Error(`Karantina dosyası okunamadı (${filePath}): ${err?.message || String(err)}`);
  }
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(`Karantina dosyası bozuk JSON (${filePath}): ${err?.message || String(err)}`);
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.anomalies)) {
    throw new Error(`Karantina dosyası şeması geçersiz (${filePath}): 'anomalies' dizisi bulunamadı.`);
  }
  return {
    ...createInitialQuarantineStore(),
    ...parsed,
    anomalies: parsed.anomalies,
  };
}

export function quarantineIdentityKey(entry) {
  const prevVal = entry?.prevPrice ?? null;
  const nextVal = entry?.nextPrice ?? entry?.price ?? null;
  return `${entry?.itemId}|${prevVal}|${nextVal}`;
}

export function mergeQuarantineAnomalies(store, anomalies, nowUtc = new Date().toISOString()) {
  const existing = Array.isArray(store?.anomalies) ? store.anomalies : [];
  const byKey = new Map();
  for (const entry of existing) {
    if (!entry || typeof entry !== 'object') continue;
    const key = quarantineIdentityKey(entry);
    if (!byKey.has(key)) byKey.set(key, entry);
  }

  const added = [];
  for (const anom of anomalies || []) {
    const nextPrice = anom.nextPrice ?? anom.price;
    const normalized = {
      itemId: anom.itemId,
      prevPrice: anom.prevPrice ?? null,
      nextPrice,
    };
    const key = quarantineIdentityKey(normalized);
    if (byKey.has(key)) continue;
    const record = {
      date: anom.date,
      itemId: anom.itemId,
      prevPrice: anom.prevPrice ?? null,
      nextPrice,
      ratio: anom.ratio ?? null,
      kind: anom.kind ?? null,
      source: anom.source ?? null,
      reason: anom.reason ?? null,
      status: 'pending_review',
      detected_at_utc: nowUtc,
    };
    byKey.set(key, record);
    added.push(record);
  }

  const merged = [...byKey.values()].sort((a, b) => {
    const dateCmp = String(a.date || '').localeCompare(String(b.date || ''));
    if (dateCmp !== 0) return dateCmp;
    const itemCmp = String(a.itemId || '').localeCompare(String(b.itemId || ''));
    if (itemCmp !== 0) return itemCmp;
    return Number(a.nextPrice ?? 0) - Number(b.nextPrice ?? 0);
  });

  const totalPending = merged.filter((a) => a.status === 'pending_review').length;

  return {
    updatedStore: {
      ...createInitialQuarantineStore(),
      ...store,
      last_updated_utc: added.length > 0 ? nowUtc : store?.last_updated_utc ?? null,
      anomalies: merged,
    },
    added,
    totalPending,
    changed: added.length > 0,
  };
}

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

function findAtletikTariffPrice(sksdbSource, tableKey, rowLabel, colIndex) {
  if (!sksdbSource || sksdbSource.status !== 'ok') return null;
  const page = sksdbSource.data?.pages?.atletik_ucretleri;
  const tables = page?.tariff_tables;
  if (!Array.isArray(tables) || tables.length === 0) return null;
  const table = tables.find((t) => t?.key === tableKey);
  if (!table || !Array.isArray(table.rows)) return null;
  const row = table.rows.find((r) => normalizeText(r?.label) === normalizeText(rowLabel));
  const price = row?.prices?.[colIndex];
  if (!isValidNumber(price)) return null;
  const parts = [table.group, table.membership, row.label, table.headers?.[colIndex]].filter(Boolean);
  return {
    price,
    detail: parts.join(' · '),
    sourceUrl: page.url || undefined,
  };
}

function findOfisgrossProductPrice(ofisSource, itemId, fallbackMatcher, excludeRe = null) {
  if (!ofisSource || (ofisSource.status !== 'ok' && ofisSource.status !== 'partial')) return null;

  const direct = ofisSource.data?.tracked_items?.[itemId];
  if (direct && isValidNumber(direct.price_try)) {
    return {
      price: direct.price_try,
      detail: direct.name || itemId,
      sourceUrl: direct.url || 'https://www.ofisgross.com.tr',
    };
  }

  const products = ofisSource.data?.sampled_products;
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
        sourceUrl: product.url || 'https://www.ofisgross.com.tr',
      };
    }
  }
  return null;
}

function findSokProductPrice(sokSource, itemId, fallbackMatcher, excludeRe = null) {
  if (!sokSource || (sokSource.status !== 'ok' && sokSource.status !== 'partial')) return null;

  const direct = sokSource.data?.tracked_items?.[itemId];
  if (direct && direct.in_stock !== false && isValidNumber(direct.price_try)) {
    const suffixParts = [];
    if (direct.matched_via && String(direct.matched_via).startsWith('fallback')) {
      suffixParts.push('yedek SKU');
    }
    if (direct.normalized && direct.observed_qty && direct.target_qty) {
      suffixParts.push(`gramaj normalize: ${direct.observed_qty}->${direct.target_qty}`);
    }
    const baseDetail = direct.name || itemId;
    return {
      price: direct.price_try,
      detail: suffixParts.length > 0 ? `${baseDetail} (${suffixParts.join(', ')})` : baseDetail,
      sourceUrl: direct.url || 'sokmarket.com.tr',
    };
  }

  const products = sokSource.data?.sampled_products;
  if (!Array.isArray(products) || products.length === 0) return null;

  for (const product of products) {
    if (product?.in_stock === false) continue;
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
  // ŞOK Market (sokmarket.com.tr — shared SSOT specs from scripts/lib/tracked_specs.mjs)
  // -------------------------------------------------------------------------
  ...SOK_TRACKED_SPECS.map(({ itemId, categoryKey = 'sok_market', re, excludeRe, minPrice, maxPrice }) => ({
    sourceKey: 'sok_market',
    sourceLabel: 'ŞOK Market (sokmarket.com.tr)',
    categoryKey,
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      return findSokProductPrice(run.sources?.sok_market, itemId, re, excludeRe);
    },
  })),

  // -------------------------------------------------------------------------
  // OfisGross Kırtasiye (ofisgross.com.tr — shared SSOT specs from scripts/lib/tracked_specs.mjs)
  // -------------------------------------------------------------------------
  ...OFISGROSS_TRACKED_SPECS.map(({ itemId, re, excludeRe, minPrice, maxPrice }) => ({
    sourceKey: 'ofisgross',
    sourceLabel: 'OfisGross (ofisgross.com.tr)',
    categoryKey: 'kirtasiye_ofisgross',
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      return findOfisgrossProductPrice(run.sources?.ofisgross, itemId, re, excludeRe);
    },
  })),

  // -------------------------------------------------------------------------
  // HacettepeAtletik resmî üyelik ücretleri (atletik.hacettepe.edu.tr canlı tablo)
  // -------------------------------------------------------------------------
  ...[
    { itemId: 'hu_atletik_havuz_gunluk', tableKey: 'gunubirlik', rowLabel: 'Havuz', colIndex: 0, minPrice: 10, maxPrice: 2_000 },
    { itemId: 'hu_atletik_havuz_3ay', tableKey: 'ogrenci_bireysel', rowLabel: 'Havuz', colIndex: 0, minPrice: 100, maxPrice: 20_000 },
    { itemId: 'hu_atletik_havuz_6ay', tableKey: 'ogrenci_bireysel', rowLabel: 'Havuz', colIndex: 1, minPrice: 100, maxPrice: 20_000 },
    { itemId: 'hu_atletik_havuz_12ay', tableKey: 'ogrenci_bireysel', rowLabel: 'Havuz', colIndex: 2, minPrice: 100, maxPrice: 40_000 },
    { itemId: 'hu_atletik_fitness_3ay', tableKey: 'ogrenci_bireysel', rowLabel: 'Fitness', colIndex: 0, minPrice: 100, maxPrice: 20_000 },
    { itemId: 'hu_atletik_fitness_6ay', tableKey: 'ogrenci_bireysel', rowLabel: 'Fitness', colIndex: 1, minPrice: 100, maxPrice: 20_000 },
    { itemId: 'hu_atletik_fitness_12ay', tableKey: 'ogrenci_bireysel', rowLabel: 'Fitness', colIndex: 2, minPrice: 100, maxPrice: 40_000 },
    { itemId: 'hu_atletik_kombine_2026', tableKey: 'ogrenci_bireysel', rowLabel: 'Havuz+Fitness', colIndex: 2, minPrice: 100, maxPrice: 60_000 },
    { itemId: 'hu_atletik_personel_12ay_havuz', tableKey: 'personel_emekli_bireysel', rowLabel: 'Havuz', colIndex: 2, minPrice: 100, maxPrice: 80_000 },
    { itemId: 'hu_atletik_mezun_12ay_havuz', tableKey: 'mezun_bireysel', rowLabel: 'Havuz', colIndex: 2, minPrice: 100, maxPrice: 100_000 },
  ].map(({ itemId, tableKey, rowLabel, colIndex, minPrice, maxPrice }) => ({
    sourceKey: 'hacettepe_sksdb',
    sourceLabel: 'HacettepeAtletik Resmî Ücret Tablosu',
    categoryKey: 'hacettepe_atletik_ve_otopark',
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      return findAtletikTariffPrice(run.sources?.hacettepe_sksdb, tableKey, rowLabel, colIndex);
    },
  })),

  // -------------------------------------------------------------------------
  // MarketFiyatı Beytepe çoklu zincir birim medyan sepeti (marketfiyati.org.tr)
  // -------------------------------------------------------------------------
  ...MARKETFIYATI_BASKET_SPECS.map(({ itemId, minPrice, maxPrice }) => ({
    sourceKey: 'marketfiyati_beytepe',
    sourceLabel: 'MarketFiyatı Beytepe Çoklu Zincir Medyanı (marketfiyati.org.tr)',
    categoryKey: 'marketfiyati_beytepe_medyan',
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      const src = run.sources?.marketfiyati_beytepe;
      if (!src || (src.status !== 'ok' && src.status !== 'partial')) return null;
      const item = src.data?.tracked_items?.[itemId];
      if (!item || !isValidNumber(item.price_try)) return null;
      const chainList = Array.isArray(item.chains) && item.chains.length > 0
        ? item.chains.join(', ')
        : 'çoklu zincir';
      return {
        price: item.price_try,
        detail: `${item.chain_count || 1} zincir medyanı (${chainList}) · ${item.unit || 'birim'}`,
        sourceUrl: 'https://marketfiyati.org.tr/',
      };
    },
  })),

  // -------------------------------------------------------------------------
  // Haftalık dijital öğrenci abonelikleri (Spotify & YouTube Premium Öğrenci)
  // -------------------------------------------------------------------------
  ...[
    {
      itemId: 'spotify_premium_ogrenci',
      defaultUrl: 'https://www.spotify.com/tr-tr/student/',
      minPrice: 15,
      maxPrice: 500,
    },
    {
      itemId: 'youtube_premium_ogrenci',
      defaultUrl: 'https://www.youtube.com/premium',
      minPrice: 15,
      maxPrice: 500,
    },
  ].map(({ itemId, defaultUrl, minPrice, maxPrice }) => ({
    sourceKey: 'digital_subscriptions',
    sourceLabel: 'Dijital Öğrenci Abonelik Tarifesi',
    categoryKey: 'bilgi_iletisim_ogrenci',
    itemId,
    minPrice,
    maxPrice,
    extract(run) {
      const src = run.sources?.digital_subscriptions;
      if (!src || (src.status !== 'ok' && src.status !== 'partial')) return null;
      const item = src.data?.tracked_items?.[itemId];
      if (!item || !isValidNumber(item.price_try)) return null;
      return {
        price: item.price_try,
        detail: item.label || itemId,
        sourceUrl: item.url || defaultUrl,
      };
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
 *
 * @param {any} snapshotsDoc
 * @param {any} pricesDoc
 * @param {{ monthlyCheckpoints?: boolean, allowAnomalies?: boolean, approvedAnomalies?: Array<Record<string, any>> }} [options]
 */
export function syncSnapshotsToPrices(
  snapshotsDoc,
  pricesDoc,
  {
    monthlyCheckpoints = true,
    allowAnomalies = false,
    approvedAnomalies = [],
  } = {}
) {
  const approvedKeys = new Set(
    (Array.isArray(approvedAnomalies) ? approvedAnomalies : [])
      .filter((entry) => entry && entry.status === 'approved')
      .map((entry) => quarantineIdentityKey(entry))
  );
  const isAnomalyApproved = (itemId, prevPrice, nextPrice) =>
    allowAnomalies ||
    approvedKeys.has(quarantineIdentityKey({ itemId, prevPrice: prevPrice ?? null, nextPrice }));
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
    inserted: /** @type {any[]} */ ([]),
    updated: /** @type {any[]} */ ([]),
    skipped_same_date: 0,
    skipped_unchanged_same_month: 0,
    skipped_changes_only: 0,
    skipped_missing_source: 0,
    manual_conflicts: /** @type {any[]} */ ([]),
    anomalies: /** @type {any[]} */ ([]),
    anomalies_quarantined: 0,
    missing_targets: /** @type {string[]} */ ([]),
    osym_registry_audit: {
      checked: false,
      points_checked: 0,
      mismatch_count: 0,
      mismatches: /** @type {any[]} */ ([]),
    },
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

      if (!Array.isArray(targetItem.observations)) {
        targetItem.observations = [];
      }
      targetItem.observations.sort((a, b) => String(a.date).localeCompare(String(b.date)));

      const sameDateObs = targetItem.observations.find((o) => o.date === runDate);
      const prevObs = [...targetItem.observations]
        .reverse()
        .find((o) => typeof o.date === 'string' && o.date < runDate);

      const price = round2(extracted.price);
      const sourceRef = extracted.sourceUrl || mapping.sourceLabel;
      if (
        (price < mapping.minPrice || price > mapping.maxPrice) &&
        !isAnomalyApproved(mapping.itemId, prevObs?.price ?? null, price)
      ) {
        const ratio = prevObs && isValidNumber(prevObs.price)
          ? Number((price / prevObs.price).toFixed(4))
          : null;
        report.anomalies.push({
          date: runDate,
          itemId: mapping.itemId,
          prevPrice: prevObs?.price ?? null,
          nextPrice: price,
          price,
          ratio,
          source: sourceRef,
          kind: 'out_of_bounds',
          reason: `Out of configured bounds [${mapping.minPrice}, ${mapping.maxPrice}]`,
        });
        continue;
      }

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

        if (!isAnomalyApproved(mapping.itemId, prevObs?.price ?? null, price) && prevObs && isValidNumber(prevObs.price)) {
          const ratio = price / prevObs.price;
          if (ratio > MAX_SINGLE_STEP_RATIO || ratio < MIN_SINGLE_STEP_RATIO) {
            report.anomalies.push({
              date: runDate,
              itemId: mapping.itemId,
              prevPrice: prevObs.price,
              nextPrice: price,
              price,
              ratio: Number(ratio.toFixed(4)),
              source: sourceRef,
              kind: 'single_step_ratio',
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

      if (!isAnomalyApproved(mapping.itemId, prevObs?.price ?? null, price) && prevObs && isValidNumber(prevObs.price)) {
        const ratio = price / prevObs.price;
        if (ratio > MAX_SINGLE_STEP_RATIO || ratio < MIN_SINGLE_STEP_RATIO) {
          report.anomalies.push({
            date: runDate,
            itemId: mapping.itemId,
            prevPrice: prevObs.price,
            nextPrice: price,
            price,
            ratio: Number(ratio.toFixed(4)),
            source: sourceRef,
            kind: 'single_step_ratio',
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

  // Audit the verified ÖSYM fee registry collected from official guide PDFs
  // against the canonical `osym_sinav_ucretleri` observations in prices.json.
  const osymRun = [...validRuns]
    .reverse()
    .find(
      (r) =>
        r.sources?.osym_fees?.status === 'ok' &&
        (Array.isArray(r.sources.osym_fees.data?.verified_fee_registry) ||
          Number(r.sources.osym_fees.data?.registry_item_count || 0) >= 6)
    );
  if (osymRun) {
    const audit = report.osym_registry_audit;
    audit.checked = true;
    audit.source_run_date = osymRun.date;
    const osymItems = new Map(
      (updatedPrices.categories.osym_sinav_ucretleri?.items || []).map((item) => [item.id, item])
    );
    const registryEntries = Array.isArray(osymRun.sources.osym_fees.data?.verified_fee_registry)
      ? osymRun.sources.osym_fees.data.verified_fee_registry
      : OSYM_FEE_REGISTRY;
    for (const entry of registryEntries) {
      const target = osymItems.get(entry.item_id);
      if (!target) {
        audit.mismatches.push({ itemId: entry.item_id, reason: 'missing item in prices.json' });
        audit.mismatch_count += 1;
        continue;
      }
      const obsByDate = new Map((target.observations || []).map((o) => [o.date, o.price]));
      for (const point of entry.schedule || []) {
        audit.points_checked += 1;
        if (obsByDate.get(point.date) !== point.price) {
          audit.mismatches.push({
            itemId: entry.item_id,
            date: point.date,
            registryPrice: point.price,
            pricesJsonPrice: obsByDate.get(point.date) ?? null,
          });
          audit.mismatch_count += 1;
        }
      }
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

  report.anomalies_quarantined = allowAnomalies ? 0 : report.anomalies.length;
  return { updatedPrices, changed, report };
}

function normalizeWebTufeSubgroupMonthly(rows) {
  if (!Array.isArray(rows)) return [];
  const cleaned = [];
  const seenNames = new Set();

  for (const row of rows) {
    if (!row || typeof row.name !== 'string') continue;
    if (!isValidNumber(row.weight)) continue;
    if (!isFinitePct(row.mom, -25, 50) || !isFinitePct(row.yoy, -50, 400)) continue;

    const byPeriod = new Map();
    for (const m of Array.isArray(row.monthly) ? row.monthly : []) {
      if (!m || !PERIOD_RE.test(m.period) || !isFinitePct(m.mom, -25, 50)) continue;
      byPeriod.set(m.period, round2(m.mom));
    }
    const monthly = [...byPeriod.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([period, mom]) => ({ period, mom }));
    if (monthly.length < 2) continue;

    const name = row.name.trim();
    if (!name || seenNames.has(name)) continue;
    seenNames.add(name);

    cleaned.push({
      name,
      weight: round2(row.weight),
      mom: round2(row.mom),
      yoy: round2(row.yoy),
      yoy_contrib:
        typeof row.yoy_contrib === 'number' && Number.isFinite(row.yoy_contrib)
          ? round2(row.yoy_contrib)
          : 0,
      monthly,
    });
  }

  return cleaned.sort((a, b) => b.weight - a.weight);
}

/**
 * Merges incoming rolling-window Web TÜFE monthly subgroup/group series with
 * previously archived points so historical months (e.g. 2026-01) are never dropped
 * when Web TÜFE's 12-month display window rolls forward.
 */
function mergeSubgroupMonthlyHistory(existingRows, incomingRows) {
  const existingByName = new Map();
  for (const row of Array.isArray(existingRows) ? existingRows : []) {
    if (row && typeof row.name === 'string') {
      existingByName.set(row.name.trim(), row);
    }
  }
  return incomingRows.map((inc) => {
    const prev = existingByName.get(inc.name.trim());
    if (!prev || !Array.isArray(prev.monthly) || prev.monthly.length === 0) {
      return inc;
    }
    const byPeriod = new Map();
    for (const pt of prev.monthly) {
      if (pt && PERIOD_RE.test(pt.period) && isFinitePct(pt.mom, -25, 50)) {
        byPeriod.set(pt.period, { ...pt });
      }
    }
    for (const pt of inc.monthly) {
      byPeriod.set(pt.period, { ...pt });
    }
    const mergedMonthly = [...byPeriod.values()].sort((a, b) => a.period.localeCompare(b.period));
    return { ...inc, monthly: mergedMonthly };
  });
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
    apparel_subgroups_updated: false,
    alctob_subgroups_updated: false,
    main_groups_updated: false,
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
        newRow.prelim_as_of_date = latestRun.date;
      }
      updatedWebTufe.webtufe_monthly.push(newRow);
      byPeriod.set(newRow.period, newRow);
      report.periods_added.push(newRow.period);
      continue;
    }

    // Existing period: keep month mutable while `prelim` is true OR official TÜİK figure has not arrived yet
    // so Web TÜFE final revisions published on days 1–3 of the next month are never dropped.
    let rowChanged = false;
    const isMutableMonth =
      Boolean(existing.prelim) ||
      existing.tuik_mom === null ||
      existing.tuik_mom === undefined ||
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

    // Clear `prelim` flag ONLY once official TÜİK monthly figure is published (not merely on day 1 of next month)
    if (existing.prelim && existing.tuik_mom !== null && existing.tuik_mom !== undefined) {
      delete existing.prelim;
      delete existing.prelim_as_of_date;
      rowChanged = true;
    } else if (existing.prelim) {
      const targetAsOf = latestRun.date;
      if (!existing.prelim_as_of_date || (rowChanged && existing.prelim_as_of_date !== targetAsOf)) {
        existing.prelim_as_of_date = targetAsOf;
        rowChanged = true;
      }
    }

    if (rowChanged) {
      report.periods_updated.push(incoming.period);
    }
  }

  updatedWebTufe.webtufe_monthly.sort((a, b) => a.period.localeCompare(b.period));

  // Refresh latest food subgroups table using the same finite & range bounds as validate_data.mjs
  if (Array.isArray(wtData.food_subgroups) && wtData.food_subgroups.length >= 10) {
    const cleanedSubgroups = wtData.food_subgroups
      .filter(
        (s) =>
          s &&
          typeof s.name === 'string' &&
          s.name.trim().length > 0 &&
          Number.isFinite(s.weight) &&
          s.weight > 0 &&
          s.weight <= 100 &&
          Number.isFinite(s.mom) &&
          s.mom >= -25 &&
          s.mom <= 50 &&
          Number.isFinite(s.yoy) &&
          s.yoy >= -50 &&
          s.yoy <= 400
      )
      .map((s) => ({
        name: s.name.trim(),
        weight: round2(s.weight),
        mom: round2(s.mom),
        yoy: round2(s.yoy),
        yoy_contrib: Number.isFinite(s.yoy_contrib) ? round2(s.yoy_contrib) : 0,
      }));

    if (cleanedSubgroups.length >= 10) {
      const prevLatestJson = JSON.stringify(
        updatedWebTufe.webtufe_food_subgroups_latest ||
          updatedWebTufe.webtufe_food_subgroups_dec_2026 ||
          []
      );
      const nextJson = JSON.stringify(cleanedSubgroups);
      if (prevLatestJson !== nextJson || !Array.isArray(updatedWebTufe.webtufe_food_subgroups_latest)) {
        updatedWebTufe.webtufe_food_subgroups_latest = cleanedSubgroups;
        // Maintain legacy alias during schema transition
        updatedWebTufe.webtufe_food_subgroups_dec_2026 = cleanedSubgroups;
        report.food_subgroups_updated = true;
      }
    }
  }

  // Refresh apparel / alcohol-tobacco / comms subgroup monthly series with period-agnostic
  // canonical keys (`*_latest`) plus backward-compatible `*_dec_2026` aliases.
  report.comms_subgroups_updated = false;
  const subgroupMonthly = wtData.subgroup_monthly_series;
  const subgroupTargets = [
    {
      incomingKey: 'apparel',
      latestMonthlyKey: 'webtufe_apparel_subgroups_monthly_latest',
      latestSummaryKey: 'webtufe_apparel_subgroups_latest',
      legacyMonthlyKey: 'webtufe_apparel_subgroups_monthly_dec_2026',
      legacySummaryKey: 'webtufe_apparel_subgroups_dec_2026',
      reportKey: 'apparel_subgroups_updated',
      minCount: 5,
    },
    {
      incomingKey: 'alctob',
      latestMonthlyKey: 'webtufe_alctob_subgroups_monthly_latest',
      latestSummaryKey: 'webtufe_alctob_subgroups_latest',
      legacyMonthlyKey: 'webtufe_alctob_subgroups_monthly_dec_2026',
      legacySummaryKey: 'webtufe_alctob_subgroups_dec_2026',
      reportKey: 'alctob_subgroups_updated',
      minCount: 4,
    },
    {
      incomingKey: 'comms',
      latestMonthlyKey: 'webtufe_comms_subgroups_monthly_latest',
      latestSummaryKey: 'webtufe_comms_subgroups_latest',
      legacyMonthlyKey: null,
      legacySummaryKey: 'webtufe_comms_subgroups_dec_2026',
      reportKey: 'comms_subgroups_updated',
      minCount: 3,
    },
  ];

  for (const target of subgroupTargets) {
    const cleaned = normalizeWebTufeSubgroupMonthly(subgroupMonthly?.[target.incomingKey]);
    if (cleaned.length < target.minCount) continue;
    const existingMonthly =
      updatedWebTufe[target.latestMonthlyKey] ||
      (target.legacyMonthlyKey ? updatedWebTufe[target.legacyMonthlyKey] : null) ||
      [];
    const merged = mergeSubgroupMonthlyHistory(existingMonthly, cleaned);
    const summary = merged.map(({ monthly, ...rest }) => rest);
    const nextMonthlyJson = JSON.stringify(merged);
    const nextSummaryJson = JSON.stringify(summary);
    const prevMonthlyJson = JSON.stringify(existingMonthly);
    const prevSummaryJson = JSON.stringify(
      updatedWebTufe[target.latestSummaryKey] ||
        (target.legacySummaryKey ? updatedWebTufe[target.legacySummaryKey] : null) ||
        []
    );
    if (
      nextMonthlyJson !== prevMonthlyJson ||
      nextSummaryJson !== prevSummaryJson ||
      !Array.isArray(updatedWebTufe[target.latestMonthlyKey]) ||
      !Array.isArray(updatedWebTufe[target.latestSummaryKey])
    ) {
      updatedWebTufe[target.latestMonthlyKey] = merged;
      updatedWebTufe[target.latestSummaryKey] = summary;
      if (target.legacyMonthlyKey) updatedWebTufe[target.legacyMonthlyKey] = merged;
      if (target.legacySummaryKey) updatedWebTufe[target.legacySummaryKey] = summary;
      report[target.reportKey] = true;
    }
  }

  // Persist all 13 Web TÜFE main COICOP groups (weight + monthly MoM/YoY history)
  if (Array.isArray(wtData.main_groups_monthly) && wtData.main_groups_monthly.length >= 10) {
    const cleanedMainGroups = [];
    const seenGroupNames = new Set();
    for (const grp of wtData.main_groups_monthly) {
      if (!grp || typeof grp.name !== 'string') continue;
      const name = grp.name.trim();
      if (!name || seenGroupNames.has(name)) continue;
      if (!isValidNumber(grp.weight) || grp.weight > 100) continue;
      if (!isFinitePct(grp.mom, -25, 50) || !isFinitePct(grp.yoy, -50, 400)) continue;
      const byPeriodMap = new Map();
      for (const m of Array.isArray(grp.monthly) ? grp.monthly : []) {
        if (!m || !PERIOD_RE.test(m.period) || !isFinitePct(m.mom, -25, 50)) continue;
        const pt = { period: m.period, mom: round2(m.mom) };
        if (m.yoy !== null && m.yoy !== undefined && isFinitePct(m.yoy, -50, 400)) {
          pt.yoy = round2(m.yoy);
        }
        byPeriodMap.set(m.period, pt);
      }
      const monthly = [...byPeriodMap.values()].sort((a, b) => a.period.localeCompare(b.period));
      if (monthly.length < 2) continue;
      seenGroupNames.add(name);
      cleanedMainGroups.push({
        name,
        weight: round2(grp.weight),
        mom: round2(grp.mom),
        yoy: round2(grp.yoy),
        yoy_contrib:
          typeof grp.yoy_contrib === 'number' && Number.isFinite(grp.yoy_contrib)
            ? round2(grp.yoy_contrib)
            : 0,
        monthly,
      });
    }
    cleanedMainGroups.sort((a, b) => b.weight - a.weight);
    if (cleanedMainGroups.length >= 10) {
      const existingMain = updatedWebTufe.webtufe_main_groups_latest || [];
      const mergedMain = mergeSubgroupMonthlyHistory(existingMain, cleanedMainGroups);
      const prevMainJson = JSON.stringify(existingMain);
      const nextMainJson = JSON.stringify(mergedMain);
      if (prevMainJson !== nextMainJson) {
        updatedWebTufe.webtufe_main_groups_latest = mergedMain;
        report.main_groups_updated = true;
      }
    }
  }

  const latestMonthlyRow = updatedWebTufe.webtufe_monthly[updatedWebTufe.webtufe_monthly.length - 1];
  const desiredPrelimAsOf = latestMonthlyRow?.prelim
    ? latestMonthlyRow.prelim_as_of_date || latestRun.date
    : null;
  let metadataPrelimChanged = false;
  if (updatedWebTufe.metadata && typeof updatedWebTufe.metadata === 'object') {
    if ((updatedWebTufe.metadata.prelim_as_of_date ?? null) !== desiredPrelimAsOf) {
      updatedWebTufe.metadata.prelim_as_of_date = desiredPrelimAsOf;
      metadataPrelimChanged = true;
    }
  }

  const changed =
    report.periods_added.length > 0 ||
    report.periods_updated.length > 0 ||
    report.food_subgroups_updated ||
    report.apparel_subgroups_updated ||
    report.alctob_subgroups_updated ||
    report.comms_subgroups_updated ||
    report.main_groups_updated ||
    metadataPrelimChanged;

  if (changed && updatedWebTufe.metadata && typeof updatedWebTufe.metadata === 'object') {
    updatedWebTufe.metadata.schema_version = 2;
    updatedWebTufe.metadata.fetched_at = latestRun.date;
    if (latestSeriesPeriod) {
      updatedWebTufe.metadata.as_of_period = latestSeriesPeriod;
      updatedWebTufe.metadata.latest_webtufe_period = latestSeriesPeriod;
      if (
        report.food_subgroups_updated ||
        report.apparel_subgroups_updated ||
        report.alctob_subgroups_updated ||
        report.comms_subgroups_updated ||
        report.main_groups_updated
      ) {
        updatedWebTufe.metadata.latest_subgroups_period = latestSeriesPeriod;
      }
    }
  }

  return { updatedWebTufe, changed, report };
}

export function diffAtletikTariffTables(prevTables, currTables) {
  if (!Array.isArray(prevTables) || !Array.isArray(currTables)) return [];
  const changes = [];
  const prevByKey = new Map(prevTables.map((t) => [t?.key, t]));
  const currByKey = new Map(currTables.map((t) => [t?.key, t]));

  for (const [key, curr] of currByKey) {
    const prev = prevByKey.get(key);
    if (!prev) {
      changes.push(`${key}: yeni ücret tablosu eklendi`);
      continue;
    }
    const prevHeaders = Array.isArray(prev.headers) ? prev.headers : [];
    const currHeaders = Array.isArray(curr.headers) ? curr.headers : [];
    for (let col = 0; col < Math.max(prevHeaders.length, currHeaders.length); col += 1) {
      if ((prevHeaders[col] ?? null) !== (currHeaders[col] ?? null)) {
        changes.push(
          `${key}: sütun ${col + 1} başlığı ${prevHeaders[col] ?? '—'} -> ${currHeaders[col] ?? '—'}`
        );
      }
    }
    const prevRows = new Map((prev.rows || []).map((r) => [normalizeText(r?.label), r]));
    for (const currRow of curr.rows || []) {
      const rowKey = normalizeText(currRow?.label);
      const prevRow = prevRows.get(rowKey);
      if (!prevRow) {
        changes.push(`${key} · ${currRow.label}: yeni satır`);
        continue;
      }
      const prevPrices = Array.isArray(prevRow.prices) ? prevRow.prices : [];
      const currPrices = Array.isArray(currRow.prices) ? currRow.prices : [];
      for (let col = 0; col < Math.max(prevPrices.length, currPrices.length); col += 1) {
        if ((prevPrices[col] ?? null) !== (currPrices[col] ?? null)) {
          changes.push(
            `${key} · ${currRow.label} · ${currHeaders[col] ?? `#${col + 1}`}: ${prevPrices[col] ?? 'X'} -> ${currPrices[col] ?? 'X'}`
          );
        }
      }
    }
    for (const [rowKey, prevRow] of prevRows) {
      if (!(curr.rows || []).some((r) => normalizeText(r?.label) === rowKey)) {
        changes.push(`${key} · ${prevRow.label}: satır kaldırıldı`);
      }
    }
  }
  for (const [key] of prevByKey) {
    if (!currByKey.has(key)) changes.push(`${key}: ücret tablosu kaldırıldı`);
  }
  if (changes.length === 0) changes.push('tablo yapısı değişti');
  return changes;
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

  // Compare live Atletik membership tariff tables parsed from the official page
  const prevAtletikPage = prev.sources.hacettepe_sksdb.data?.pages?.atletik_ucretleri;
  const currAtletikPage = curr.sources.hacettepe_sksdb.data?.pages?.atletik_ucretleri;
  const prevTables = prevAtletikPage?.tariff_tables;
  const currTables = currAtletikPage?.tariff_tables;
  if (
    Array.isArray(prevTables) &&
    prevTables.length > 0 &&
    Array.isArray(currTables) &&
    currTables.length > 0 &&
    JSON.stringify(prevTables) !== JSON.stringify(currTables)
  ) {
    alerts.push({
      type: 'atletik_tariff_changed',
      date: curr.date,
      page: 'atletik_ucretleri',
      url:
        currAtletikPage.url ||
        'https://atletik.hacettepe.edu.tr/uyelik-tipi/uyelik-ucretleri',
      label: 'HacettepeAtletik Üyelik Ücretleri',
      changes: diffAtletikTariffTables(prevTables, currTables).slice(0, 30),
    });
  }

  // Compare SKSDB yemekhane/beslenme announcements for new tariff/menu notices
  const prevYemekAnns = prev.sources.hacettepe_sksdb.data?.pages?.sksdb_yemekhane_duyurulari?.announcements || [];
  const currYemekAnns = curr.sources.hacettepe_sksdb.data?.pages?.sksdb_yemekhane_duyurulari?.announcements || [];
  if (prevYemekAnns.length > 0 && currYemekAnns.length > 0) {
    const prevAnnUrls = new Set(prevYemekAnns.map((a) => a?.url).filter(Boolean));
    for (const ann of currYemekAnns) {
      if (ann?.url && !prevAnnUrls.has(ann.url)) {
        alerts.push({
          type: 'new_yemekhane_announcement',
          date: curr.date,
          page: 'sksdb_yemekhane_duyurulari',
          url: ann.url,
          label: ann.text || null,
        });
      }
    }
  }

  // Compare weekly EPDK electricity tariff table links
  const digitalRuns = [...snapshotsDoc.runs]
    .filter((r) => {
      const st = r?.sources?.digital_subscriptions?.status;
      return st === 'ok' || st === 'partial';
    })
    .sort((a, b) => String(a.date).localeCompare(String(b.date)));
  if (digitalRuns.length >= 2) {
    const prevEpdk = digitalRuns[digitalRuns.length - 2].sources.digital_subscriptions.data?.epdk_tariff_watch?.links || [];
    const currEpdk = digitalRuns[digitalRuns.length - 1].sources.digital_subscriptions.data?.epdk_tariff_watch?.links || [];
    if (prevEpdk.length > 0 && currEpdk.length > 0) {
      const prevEpdkUrls = new Set(prevEpdk.map((l) => l?.url).filter(Boolean));
      for (const link of currEpdk) {
        if (link?.url && !prevEpdkUrls.has(link.url)) {
          alerts.push({
            type: 'new_epdk_tariff_link',
            date: digitalRuns[digitalRuns.length - 1].date,
            page: 'epdk_tariff_watch',
            url: link.url,
            label: link.text || null,
          });
        }
      }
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
  let quarantinePath = DEFAULT_QUARANTINE_PATH;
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
    } else if (arg === '--quarantine' && argv[i + 1]) {
      quarantinePath = resolve(process.cwd(), argv[i + 1]);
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
    quarantinePath,
    reportJsonPath,
  };
}

async function main() {
  const args = parseCliArgs(process.argv.slice(2));
  const nowUtc = new Date().toISOString();

  const [snapshotsDoc, pricesDoc, webtufeDoc] = await Promise.all([
    readJsonStrict(args.snapshotsPath, 'automated_snapshots.json'),
    readJsonStrict(args.pricesPath, 'prices.json'),
    args.skipWebTufe
      ? Promise.resolve(null)
      : readJsonStrict(args.webtufePath, 'webtufe_and_weights.json'),
  ]);

  const existingQuarantine = await loadQuarantineStore(args.quarantinePath);
  const approvedAnomalies = existingQuarantine.anomalies.filter(
    (entry) => entry && entry.status === 'approved'
  );

  const pricesResult = syncSnapshotsToPrices(snapshotsDoc, pricesDoc, {
    monthlyCheckpoints: args.monthlyCheckpoints,
    allowAnomalies: args.allowAnomalies,
    approvedAnomalies,
  });

  const webtufeResult = webtufeDoc
    ? syncSnapshotsToWebTufe(snapshotsDoc, webtufeDoc)
    : { updatedWebTufe: null, changed: false, report: { skipped_reason: '--skip-webtufe' } };

  const tariffAlerts = detectTariffAlerts(snapshotsDoc);

  const pr = pricesResult.report;
  const wr = webtufeResult.report;

  // K1: Anomali karantinası — [0.4x, 2.5x] veya sınır dışı anomalileri
  // data/quarantine_anomalies.json dosyasına tekilleştirerek kaydet.
  let quarantineResult = {
    updatedStore: null,
    added: [],
    totalPending: 0,
    changed: false,
  };
  if (!args.allowAnomalies && pr.anomalies.length > 0) {
    quarantineResult = mergeQuarantineAnomalies(existingQuarantine, pr.anomalies, nowUtc);
    pr.anomalies_quarantined = quarantineResult.added.length;
    if (!args.dryRun && quarantineResult.changed) {
      writeJsonAtomic(args.quarantinePath, quarantineResult.updatedStore, { backup: true });
      console.log(
        `[sync_prices] Quarantined ${quarantineResult.added.length} new anomal(y/ies) to ${args.quarantinePath} (total pending: ${quarantineResult.totalPending})`
      );
    }
  } else {
    pr.anomalies_quarantined = 0;
  }

  console.log(
    `[sync_prices] Scanned ${pr.runs_scanned} snapshot run(s) (latest: ${pr.latest_snapshot_date ?? 'none'})${args.dryRun ? ' [DRY RUN]' : ''}`
  );
  console.log(
    `[sync_prices] prices.json: inserted=${pr.inserted.length}, updated=${pr.updated.length}, skipped_same_date=${pr.skipped_same_date}, skipped_unchanged_same_month=${pr.skipped_unchanged_same_month}, anomalies=${pr.anomalies.length}, anomalies_quarantined=${pr.anomalies_quarantined}, manual_conflicts=${pr.manual_conflicts.length}`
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
    console.warn(`  ! [anomaly quarantined] ${anom.date} ${anom.itemId}: ${anom.price} TL — ${anom.reason}`);
  }
  for (const conf of pr.manual_conflicts) {
    console.warn(
      `  ! [manual conflict preserved] ${conf.date} ${conf.itemId}: prices.json=${conf.existingPrice} TL vs snapshot=${conf.snapshotPrice} TL`
    );
  }
  if (pr.missing_targets.length > 0) {
    console.warn(`  ! [missing targets in prices.json] ${pr.missing_targets.join(', ')}`);
  }
  if (pr.osym_registry_audit?.checked) {
    console.log(
      `[sync_prices] OSYM registry audit: ${pr.osym_registry_audit.points_checked} fee points checked, ${pr.osym_registry_audit.mismatch_count} mismatch(es)`
    );
    for (const mismatch of pr.osym_registry_audit.mismatches.slice(0, 10)) {
      console.warn(`  ! [OSYM registry mismatch] ${JSON.stringify(mismatch)}`);
    }
  }

  if (webtufeDoc) {
    if (wr.skipped_reason) {
      console.log(`[sync_prices] webtufe_and_weights.json: skipped (${wr.skipped_reason})`);
    } else {
      console.log(
        `[sync_prices] webtufe_and_weights.json (run ${wr.source_run_date}): added=[${wr.periods_added.join(', ')}], updated=[${wr.periods_updated.join(', ')}], food_subgroups_updated=${wr.food_subgroups_updated}, apparel_subgroups_updated=${wr.apparel_subgroups_updated}, alctob_subgroups_updated=${wr.alctob_subgroups_updated}, main_groups_updated=${wr.main_groups_updated}`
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
    generated_at_utc: nowUtc,
    dry_run: args.dryRun,
    prices_changed: pricesResult.changed,
    webtufe_changed: webtufeResult.changed,
    quarantine_changed: !args.dryRun && quarantineResult.changed,
    site_data_changed: pricesResult.changed || webtufeResult.changed,
    anomalies_quarantined: pr.anomalies_quarantined,
    quarantine_pending_count: quarantineResult.totalPending,
    quarantined_anomalies: quarantineResult.added,
    prices: pr,
    webtufe: wr,
    tariff_alerts: tariffAlerts,
  };

  if (args.reportJsonPath) {
    writeJsonAtomic(args.reportJsonPath, combinedReport, { backup: true });
  }

  if (!pricesResult.changed && !webtufeResult.changed) {
    if (args.dryRun && quarantineResult.added.length > 0) {
      console.log('[sync_prices] Dry run complete. No files modified.');
    } else {
      console.log('[sync_prices] No production dataset changes needed.');
    }
    return;
  }

  if (pricesResult.changed) {
    const formattedPrices = `${formatPricesJson(pricesResult.updatedPrices)}\n`;
    JSON.parse(formattedPrices);
    if (!args.dryRun) {
      writeTextAtomic(args.pricesPath, formattedPrices, { backup: true });
      console.log(`[sync_prices] Updated ${args.pricesPath}`);
    }
  }

  if (webtufeResult.changed) {
    const formattedWebTufe = `${JSON.stringify(webtufeResult.updatedWebTufe, null, 2)}\n`;
    JSON.parse(formattedWebTufe);
    if (!args.dryRun) {
      writeTextAtomic(args.webtufePath, formattedWebTufe, { backup: true });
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
