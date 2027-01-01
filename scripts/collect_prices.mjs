#!/usr/bin/env node
/**
 * Hacettepe Price Index — Automated Web Price & Tariff Snapshot Collector
 *
 * Uses Node.js 20+ built-in `fetch` (zero external dependencies).
 * Designed for scheduled GitHub Actions runs with graceful per-source
 * isolation, 15s request timeouts, bot-block detection, and rolling
 * date-deduplicated snapshots in `data/automated_snapshots.json`.
 *
 * Usage:
 *   node scripts/collect_prices.mjs
 *   node scripts/collect_prices.mjs --dry-run
 *   node scripts/collect_prices.mjs --out /tmp/test_snapshots.json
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
  matchTrackedSpecProduct,
} from './lib/tracked_specs.mjs';

export {
  MARKETFIYATI_BASKET_SPECS,
  OFISGROSS_TRACKED_SPECS,
  OSYM_FEE_REGISTRY,
  SOK_TRACKED_SPECS,
};

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);
const REPO_ROOT = resolve(__dirname, '..');
const DEFAULT_OUTPUT_PATH = resolve(REPO_ROOT, 'data', 'automated_snapshots.json');

const REQUEST_TIMEOUT_MS = 15_000;
export const MAX_RUNS = 60;

// F15: Tüm HTTP çağrıları tek bir retry/backoff sarmalayıcısından geçer.
// 429/5xx/ağ/timeout hatalarında en fazla 3 deneme; 4xx'te deneme yok.
const FETCH_MAX_ATTEMPTS = 3;
const RETRY_BASE_DELAY_MS = 500; // 1. bekleme ~500ms, 2. bekleme ~1500ms (+ jitter)
const RETRY_JITTER_MS = 250;
const RETRY_AFTER_MAX_MS = 30_000;
// Testlerde gerçek beklemeyi kapatmak için (üretimde kullanılmaz).
const RETRY_NO_DELAY = process.env.COLLECT_RETRY_NO_DELAY === '1';
// Aynı host'a eşzamanlı istek sayısı; WAF'ı kızdırmadan paralelliği korur.
const PER_HOST_CONCURRENCY = 3;

const RETRYABLE_STATUS = new Set([408, 425, 429, 500, 502, 503, 504]);

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 (HacettepePriceIndexBot/1.0)',
  Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.7',
  'Accept-Language': 'tr-TR,tr;q=0.9,en-US;q=0.8,en;q=0.7',
  'Cache-Control': 'no-cache',
};

// ---------------------------------------------------------------------------
// Atomik JSON yazımı (F12)
// ---------------------------------------------------------------------------

/**
 * JSON dosyalarını hedefe doğrudan yazmak yerine aynı dizinde geçici bir
 * dosyaya yazıp `rename` ile atomik olarak taşır. Böylece yarıda kalan bir
 * koşu (CI iptali, disk hatası) mevcut veri dosyasını bozuk bırakmaz.
 */
export function writeJsonAtomic(filePath, data, { backup = true } = {}) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = resolve(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`);
  const payload = `${JSON.stringify(data, null, 2)}\n`;

  try {
    writeFileSync(tmpPath, payload, 'utf8');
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
        // Yedek dosyası yoksa sorun değil.
      }
    }
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Geçici dosya zaten oluşmamış olabilir.
    }
    throw new Error(`Atomik yazma başarısız (${filePath}): ${err?.message || String(err)}`);
  }
}

// ---------------------------------------------------------------------------
// Retry/backoff + host bazlı eşzamanlılık (F15)
// ---------------------------------------------------------------------------

const hostSlots = new Map();

function sleep(ms) {
  return new Promise((resolvePromise) => setTimeout(resolvePromise, ms));
}

function hostOf(url) {
  try {
    return new URL(url).host || 'unknown';
  } catch {
    return 'invalid-url';
  }
}

async function acquireHostSlot(host) {
  const slot = hostSlots.get(host) || { active: 0, queue: [] };
  hostSlots.set(host, slot);
  if (slot.active < PER_HOST_CONCURRENCY) {
    slot.active += 1;
    return;
  }
  await new Promise((resolvePromise) => slot.queue.push(resolvePromise));
  slot.active += 1;
}

function releaseHostSlot(host) {
  const slot = hostSlots.get(host);
  if (!slot) return;
  slot.active = Math.max(0, slot.active - 1);
  const next = slot.queue.shift();
  if (next) next();
}

function retryAfterDelayMs(headers) {
  const raw = headers?.get?.('retry-after');
  if (!raw) return null;
  const seconds = Number(raw);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(seconds * 1000, RETRY_AFTER_MAX_MS);
  }
  const at = Date.parse(raw);
  if (Number.isFinite(at)) {
    return Math.max(0, Math.min(at - Date.now(), RETRY_AFTER_MAX_MS));
  }
  return null;
}

function backoffDelayMs(attempt, headers = null) {
  if (RETRY_NO_DELAY) return 0;
  const retryAfter = retryAfterDelayMs(headers);
  if (retryAfter !== null) return retryAfter;
  const base = RETRY_BASE_DELAY_MS * 3 ** (attempt - 1);
  return base + Math.floor(Math.random() * RETRY_JITTER_MS);
}

/**
 * `fetch` çağrılarının geçtiği tek merkez. Dönüş: `{ response, attempts, lastError }`.
 * Ağ/timeout/429/5xx hatalarında üstel backoff + jitter ile yeniden dener;
 * 4xx (429 hariç) yanıtlarında tekrar denemez. `Retry-After` başlığına uyar.
 */
export async function fetchWithRetry(url, { method = 'GET', headers = {}, body = undefined, maxAttempts = FETCH_MAX_ATTEMPTS, fetchImpl = fetch } = {}) {
  const host = hostOf(url);
  const attempts = [];
  let lastError = null;

  for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
    let delayMs = null;
    await acquireHostSlot(host);
    try {
      const response = await fetchImpl(url, {
        method,
        headers: { ...DEFAULT_HEADERS, ...headers },
        ...(body !== undefined ? { body } : {}),
        redirect: 'follow',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      const headerBlocked = isHardWafHeaderBlock(response.status, response.headers);
      if (headerBlocked) {
        let text = '';
        if (method !== 'HEAD') {
          try {
            text = await response.text();
          } catch {
            try {
              await response.body?.cancel();
            } catch {
              // ignore
            }
          }
        }
        attempts.push({ attempt, status: response.status, retryable: false, blocked: true });
        return {
          response,
          text,
          blocked: true,
          attempts,
          lastError: new Error(`Bot/WAF protection detected (HTTP ${response.status}) [${url}]`),
        };
      }

      const retryableStatus = RETRYABLE_STATUS.has(response.status);
      if (retryableStatus && attempt < maxAttempts) {
        attempts.push({ attempt, status: response.status, retryable: true });
        lastError = new Error(`HTTP ${response.status} (${url})`);
        delayMs = backoffDelayMs(attempt, response.headers);
        try {
          await response.body?.cancel();
        } catch {
          // Gövde zaten tüketilmiş olabilir.
        }
      } else {
        // Read response body inside the retry loop & while holding the host slot so
        // mid-stream disconnects / body timeouts are retried cleanly.
        const text = method === 'HEAD' ? '' : await response.text();
        const blocked = isBotBlocked(response.status, response.headers, text);
        attempts.push({
          attempt,
          status: response.status,
          retryable: retryableStatus && !blocked,
          blocked,
        });
        return {
          response,
          text,
          blocked,
          attempts,
          lastError: blocked
            ? new Error(`Bot/WAF protection detected (HTTP ${response.status}) [${url}]`)
            : retryableStatus
              ? new Error(`HTTP ${response.status} (${url})`)
              : null,
        };
      }
    } catch (err) {
      lastError = err;
      const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
      attempts.push({
        attempt,
        status: null,
        timeout: isTimeout,
        error: err?.message || String(err),
      });
      delayMs = backoffDelayMs(attempt);
    } finally {
      releaseHostSlot(host);
    }

    if (attempt < maxAttempts && delayMs !== null) {
      await sleep(delayMs);
    }
  }

  return { response: null, text: '', blocked: false, attempts, lastError };
}

const COICOP_GROUP_PATTERNS = [
  { key: 'gida_alkolsuz', label: 'Gıda ve Alkolsüz İçecekler', re: /g[ıi]da\s+ve\s+alkols[üu]z/i },
  { key: 'alkol_tutun', label: 'Alkollü İçecekler ve Tütün', re: /alkoll[üu]\s+i[çc]ecek/i },
  { key: 'giyim_ayakkabi', label: 'Giyim ve Ayakkabı', re: /giyim\s+ve\s+ayakkab[ıi]/i },
  { key: 'konut', label: 'Konut', re: /\bkonut\b(?:\s*,?\s*su)?/i },
  { key: 'ev_esyasi', label: 'Ev Eşyası', re: /ev\s+e[şs]yas[ıi]/i },
  { key: 'saglik', label: 'Sağlık', re: /\bsa[ğg]l[ıi]k\b/i },
  { key: 'ulastirma', label: 'Ulaştırma', re: /\bula[şs]t[ıi]rma\b/i },
  { key: 'haberlesme', label: 'Bilgi ve İletişim / Haberleşme', re: /(?:haberle[şs]me|bilgi\s+ve\s+ileti[şs]im)/i },
  { key: 'eglence_kultur', label: 'Eğlence ve Kültür', re: /e[ğg]lence.*k[üu]lt[üu]r|dinlenme.*k[üu]lt[üu]r/i },
  { key: 'egitim', label: 'Eğitim', re: /\be[ğg]itim\b/i },
  { key: 'lokanta_oteller', label: 'Lokanta ve Konaklama', re: /lokanta.*(?:otel|konaklama)/i },
  { key: 'cesitli', label: 'Çeşitli Mal ve Hizmetler', re: /[çc]e[şs]itli\s+mal/i },
];

// ---------------------------------------------------------------------------
// Generic HTTP & parsing helpers
// ---------------------------------------------------------------------------

function isHardWafHeaderBlock(status, headers) {
  const cfMitigated = (headers?.get?.('cf-mitigated') || '').toLowerCase();
  if (cfMitigated.includes('challenge')) return true;
  if (status === 403) return true;
  return false;
}

function isBotBlocked(status, headers, body = '') {
  const cfMitigated = (headers?.get?.('cf-mitigated') || '').toLowerCase();
  const server = (headers?.get?.('server') || '').toLowerCase();
  if (cfMitigated.includes('challenge')) return true;

  const snippet = body.slice(0, 8000);
  const challengeRe =
    /just a moment|attention required!?\s*\|\s*cloudflare|cf-browser-verification|challenges\.cloudflare\.com|access denied|bot protection|please verify you are a human|enable javascript and cookies to continue/i;

  if (challengeRe.test(snippet)) return true;
  if (status === 403 || status === 429) return true;
  if (status === 503 && (server.includes('cloudflare') || server.includes('ddos-guard'))) return true;
  return false;
}

async function fetchResource(url, { method = 'GET', headers = {}, body = undefined } = {}) {
  const { response, text = '', blocked = false, attempts, lastError } = await fetchWithRetry(url, {
    method,
    headers,
    body,
  });

  if (!response) {
    const err = lastError;
    const isTimeout = err?.name === 'TimeoutError' || err?.name === 'AbortError';
    const causeCode = err?.cause?.code ? ` (${err.cause.code})` : '';
    return {
      ok: false,
      status: null,
      finalUrl: url,
      headers: { contentType: null, lastModified: null, etag: null, contentLength: null },
      text: '',
      blocked: false,
      attempts: attempts.length,
      error: isTimeout
        ? `Request timed out after ${REQUEST_TIMEOUT_MS}ms (${url})`
        : `${err?.message || String(err)}${causeCode}`,
    };
  }

  return {
    ok: response.ok && !blocked,
    status: response.status,
    finalUrl: response.url || url,
    headers: {
      contentType: response.headers.get('content-type') || null,
      lastModified: response.headers.get('last-modified') || null,
      etag: response.headers.get('etag') || null,
      contentLength: response.headers.get('content-length') || null,
    },
    text,
    blocked,
    attempts: attempts.length,
    error: blocked
      ? `Bot/WAF protection detected (HTTP ${response.status}) [${url}]`
      : response.ok
        ? null
        : `HTTP ${response.status} (${url})`,
  };
}

function decodeHtmlEntities(input) {
  return input
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(Number.parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number.parseInt(dec, 10)));
}

function stripHtml(html) {
  return decodeHtmlEntities(
    html
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTitle(html) {
  const m = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  return m ? decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim() : null;
}

export function parseTurkishNumber(raw, { isPercentage = false } = {}) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/[%\s₺TLtl\u00a0]/gi, '');
  if (!cleaned) return null;

  const match = cleaned.match(/^[+-]?\d[\d.,]*/);
  if (!match) return null;
  let s = match[0];

  const hasDot = s.includes('.');
  const hasComma = s.includes(',');

  if (hasDot && hasComma) {
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  } else if (hasComma) {
    s = s.replace(',', '.');
  } else if (hasDot && !isPercentage && /^[+-]?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }

  const num = Number.parseFloat(s);
  return Number.isFinite(num) ? num : null;
}

function extractJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = re.exec(html)) !== null) {
    const raw = match[1].trim();
    if (!raw) continue;
    try {
      blocks.push(JSON.parse(raw));
    } catch {
      // Ignore malformed JSON-LD blocks
    }
  }
  return blocks;
}

function extractNextData(html) {
  const m = html.match(/<script\b[^>]*id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
  if (!m) return null;
  try {
    return JSON.parse(m[1]);
  } catch {
    return null;
  }
}

/**
 * @param {string} html
 * @param {Record<string, number> | null} [diagnostics]
 * @returns {string[]}
 */
export function extractNextFlightLines(html, diagnostics = null) {
  if (!html) return [];
  const chunks = [];
  let skippedChunks = 0;
  // Escape-aware string literal match so escaped quotes (\") inside RSC chunks never truncate early.
  const re = /self\.__next_f\.push\(\[1,"((?:\\.|[^"\\])*)"\]\)/g;
  let match;
  while ((match = re.exec(html)) !== null) {
    try {
      chunks.push(JSON.parse(`"${match[1]}"`));
    } catch {
      skippedChunks += 1;
    }
  }
  if (diagnostics && typeof diagnostics === 'object') {
    diagnostics.flight_chunks = chunks.length;
    diagnostics.skipped_flight_chunks = skippedChunks;
  }
  if (skippedChunks > 0) {
    console.warn(`[collect_prices] extractNextFlightLines: ${skippedChunks} bozuk RSC chunk atlandı`);
  }
  return chunks.join('').split('\n');
}

function findInTree(node, predicate) {
  if (!node || typeof node !== 'object') return null;
  if (predicate(node)) return node;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findInTree(item, predicate);
      if (found) return found;
    }
    return null;
  }
  for (const val of Object.values(node)) {
    const found = findInTree(val, predicate);
    if (found) return found;
  }
  return null;
}

export function extractProductsFromJsonLd(blocks, baseUrl) {
  const products = [];
  const seen = new Set();

  function visit(node) {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }

    const rawType = node['@type'];
    const types = Array.isArray(rawType) ? rawType : rawType ? [rawType] : [];
    const isProduct = types.some((t) => typeof t === 'string' && t.toLowerCase() === 'product');

    if (isProduct && node.name) {
      const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
      const rawPrice = offer?.price ?? offer?.lowPrice ?? node.price;
      const price = parseTurkishNumber(rawPrice);
      const name = String(node.name).replace(/\s+/g, ' ').trim();
      if (name && price !== null && price > 0 && price < 100_000) {
        const key = `${name.toLowerCase()}|${price}`;
        if (!seen.has(key)) {
          seen.add(key);
          let productUrl = offer?.url || node.url || null;
          if (productUrl && baseUrl) {
            try {
              productUrl = new URL(productUrl, baseUrl).href;
            } catch {
              // keep as-is
            }
          }
          products.push({
            name,
            price_try: price,
            currency: offer?.priceCurrency || 'TRY',
            url: productUrl,
          });
        }
      }
    }

    for (const val of Object.values(node)) {
      if (val && typeof val === 'object') visit(val);
    }
  }

  for (const block of blocks) visit(block);
  return products;
}

// ---------------------------------------------------------------------------
// Source 1: Web TÜFE (https://www.webtufe.com/ & /sepet-gezgini)
// ---------------------------------------------------------------------------

const MONTHS_TR_FULL = [
  'Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran',
  'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık',
];

function formatPeriodLabelTr(ym) {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return null;
  const [y, m] = ym.split('-');
  const idx = Number.parseInt(m, 10) - 1;
  return idx >= 0 && idx < 12 ? `${MONTHS_TR_FULL[idx]} ${y}` : ym;
}

function round2(v) {
  return typeof v === 'number' && Number.isFinite(v) ? Math.round(v * 100) / 100 : null;
}

function extractPercentNear(text, keywordRe, minVal, maxVal) {
  const globalRe = new RegExp(keywordRe.source, keywordRe.flags.includes('g') ? keywordRe.flags : `${keywordRe.flags}g`);
  const pctRe = /(?:%\s*([+-]?\d{1,3}(?:[.,]\d{1,2})?)|([+-]?\d{1,3}(?:[.,]\d{1,2})?)\s*%)/g;
  let match;
  while ((match = globalRe.exec(text)) !== null) {
    const forward = text.slice(
      match.index + match[0].length,
      Math.min(text.length, match.index + match[0].length + 55)
    );
    for (const pm of forward.matchAll(pctRe)) {
      const val = parseTurkishNumber(pm[1] ?? pm[2], { isPercentage: true });
      if (val !== null && val >= minVal && val <= maxVal) {
        return val;
      }
    }

    const backward = text.slice(Math.max(0, match.index - 35), match.index);
    for (const pm of [...backward.matchAll(pctRe)].reverse()) {
      const val = parseTurkishNumber(pm[1] ?? pm[2], { isPercentage: true });
      if (val !== null && val >= minVal && val <= maxVal) {
        return val;
      }
    }
  }
  return null;
}

function mapCoicopKey(groupName) {
  const matched = COICOP_GROUP_PATTERNS.find((g) => g.re.test(groupName || ''));
  if (matched) return matched.key;
  if (/sigorta/i.test(groupName || '')) return 'sigorta_finans';
  if (/mobilya/i.test(groupName || '')) return 'ev_esyasi';
  if (/ki[şs]isel|çe[şs]itli/i.test(groupName || '')) return 'cesitli';
  return String(groupName || 'diger')
    .toLocaleLowerCase('tr-TR')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}

/**
 * @param {string} html
 * @param {string[] | null} [flightLines]
 * @returns {any}
 */
export function extractWebTufeBasketPayload(html, flightLines = null) {
  const lines = flightLines ?? extractNextFlightLines(html);
  for (const line of lines) {
    if (!line.includes('"kok"') || !line.includes('"aylar"')) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    try {
      const parsed = JSON.parse(line.slice(colon + 1));
      const root = findInTree(parsed, (n) => Array.isArray(n.aylar) && n.kok && Array.isArray(n.kok.alt));
      if (root) return root;
    } catch {
      // keep scanning
    }
  }
  return null;
}

function extractWebTufeSubgroupMonthly(group, periodsYm, limit = null) {
  if (!group || !Array.isArray(group.alt) || !Array.isArray(periodsYm) || periodsYm.length === 0) {
    return [];
  }
  const rows = group.alt
    .filter((s) => s && typeof s.ad === 'string' && typeof s.agirlik === 'number' && Array.isArray(s.a))
    .map((s) => {
      const monthly = periodsYm
        .map((period, idx) => ({ period, mom: round2(s.a[idx]) }))
        .filter((m) => typeof m.mom === 'number' && Number.isFinite(m.mom));
      if (monthly.length < 2) return null;
      const lastIdx = periodsYm.indexOf(monthly[monthly.length - 1].period);
      return {
        name: s.ad,
        weight: round2(s.agirlik),
        mom: round2(s.aylik ?? s.a[lastIdx]),
        yoy: round2(s.yillik ?? (Array.isArray(s.y) ? s.y[lastIdx] : null)),
        yoy_contrib: round2(s.katkiY),
        monthly,
      };
    })
    .filter(Boolean)
    .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));
  return typeof limit === 'number' ? rows.slice(0, limit) : rows;
}

function extractWebTufeTuikComparison(html) {
  const lines = extractNextFlightLines(html);
  for (const line of lines) {
    if (!line.includes('tuikComparison')) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    try {
      const parsed = JSON.parse(line.slice(colon + 1));
      const holder = findInTree(parsed, (n) => Array.isArray(n.tuikComparison));
      if (holder) return holder.tuikComparison;
    } catch {
      // keep scanning
    }
  }
  return null;
}

export function computeTuikMonthlyFromComparison(rows) {
  if (!Array.isArray(rows) || rows.length === 0) return new Map();
  // Keep latest non-null TÜİK index value for each YYYY-MM
  const byMonth = new Map();
  for (const r of rows) {
    if (!r || typeof r.date !== 'string') continue;
    const val = r['TÜİK'];
    if (typeof val === 'number' && Number.isFinite(val) && val > 0) {
      byMonth.set(r.date.slice(0, 7), val);
    }
  }

  const months = [...byMonth.keys()].sort();
  const result = new Map();
  for (const ym of months) {
    const [yStr, mStr] = ym.split('-');
    const y = Number.parseInt(yStr, 10);
    const m = Number.parseInt(mStr, 10);
    const prevYm = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
    const prevYearYm = `${y - 1}-${mStr}`;

    const cur = byMonth.get(ym);
    const prev = byMonth.get(prevYm);
    const prevYear = byMonth.get(prevYearYm);

    const tuikMom = prev ? round2(((cur / prev) - 1) * 100) : null;
    const tuikYoy = prevYear ? round2(((cur / prevYear) - 1) * 100) : null;
    if (tuikMom !== null || tuikYoy !== null) {
      result.set(ym, { tuik_mom: tuikMom, tuik_yoy: tuikYoy });
    }
  }
  return result;
}

async function collectWebTufe() {
  const urls = ['https://www.webtufe.com/', 'https://www.webtufe.com/sepet-gezgini'];
  const [homeRes, basketRes] = await Promise.all(urls.map((u) => fetchResource(u)));

  const httpStatus = {
    homepage: homeRes.status,
    sepet_gezgini: basketRes.status,
  };

  if (homeRes.blocked && basketRes.blocked) {
    return {
      status: 'blocked',
      data: {
        urls_checked: urls,
        http_status: httpStatus,
        reason: homeRes.error || basketRes.error,
      },
    };
  }

  if (!homeRes.ok && !basketRes.ok) {
    return {
      status: 'error',
      data: {
        urls_checked: urls,
        http_status: httpStatus,
        errors: [homeRes.error, basketRes.error].filter(Boolean),
      },
    };
  }

  const pageTitle = extractTitle(homeRes.text) || extractTitle(basketRes.text);
  const homeFlightLines = homeRes.ok ? extractNextFlightLines(homeRes.text) : [];
  const basketFlightLines = basketRes.ok ? extractNextFlightLines(basketRes.text) : [];
  const basketPayload = basketRes.ok
    ? extractWebTufeBasketPayload(basketRes.text, basketFlightLines)
    : null;
  const tuikRows = homeRes.ok ? extractWebTufeTuikComparison(homeRes.text) : null;
  const tuikMonthlyMap = computeTuikMonthlyFromComparison(tuikRows);

  const todayIso = new Date().toISOString().slice(0, 10);
  const currentYm = todayIso.slice(0, 7);

  let period = null;
  let periodYm = null;
  let monthlyPct = null;
  let annualPct = null;
  let mainGroups = [];
  let mainGroupsMonthly = [];
  let monthlySeries = [];
  let foodSubgroups = [];
  let apparelSubgroupsMonthly = [];
  let alctobSubgroupsMonthly = [];
  let commsSubgroupsMonthly = [];

  if (basketPayload && Array.isArray(basketPayload.aylar) && basketPayload.kok) {
    const aylar = basketPayload.aylar;
    const periodsYm = aylar.map((d) => String(d).slice(0, 7));
    const kok = basketPayload.kok;
    const groupsRaw = Array.isArray(kok.alt) ? kok.alt : [];

    periodYm = periodsYm[periodsYm.length - 1] ?? null;
    period = formatPeriodLabelTr(periodYm);
    monthlyPct = round2(kok.aylik);
    annualPct = round2(kok.yillik);

    mainGroups = groupsRaw.map((g) => ({
      key: mapCoicopKey(g.ad),
      name: g.ad,
      weight: round2(g.agirlik),
      mom_pct: round2(g.aylik),
      yoy_pct: round2(g.yillik),
    }));

    mainGroupsMonthly = groupsRaw
      .filter((g) => g && typeof g.ad === 'string' && Array.isArray(g.a))
      .map((g) => {
        const monthly = periodsYm
          .map((period, idx) => {
            const mom = round2(g.a?.[idx]);
            const yoy = round2(Array.isArray(g.y) ? g.y[idx] : null);
            return mom !== null ? { period, mom, ...(yoy !== null ? { yoy } : {}) } : null;
          })
          .filter(Boolean);
        if (monthly.length < 2) return null;
        return {
          key: mapCoicopKey(g.ad),
          name: g.ad.trim(),
          weight: round2(g.agirlik),
          mom: round2(g.aylik),
          yoy: round2(g.yillik),
          monthly,
        };
      })
      .filter(Boolean)
      .sort((a, b) => (b.weight ?? 0) - (a.weight ?? 0));

    const findGroup = (re) => groupsRaw.find((g) => re.test(g.ad || ''));
    const gFood = findGroup(/g[ıi]da\s+ve\s+alkols[üu]z/i);
    const gApparel = findGroup(/giyim\s+ve\s+ayakkab[ıi]/i);
    const gComms = findGroup(/bilgi\s+ve\s+ileti[şs]im|haberle[şs]me/i);
    const gAlcTob = findGroup(/alkoll[üu]\s+i[çc]ecek/i);

    monthlySeries = periodsYm.map((ym, idx) => {
      const tuik = tuikMonthlyMap.get(ym);
      const entry = {
        period: ym,
        wt_mom: round2(kok.a?.[idx]),
        wt_yoy: round2(kok.y?.[idx]),
        tuik_mom: tuik?.tuik_mom ?? null,
        tuik_yoy: tuik?.tuik_yoy ?? null,
        food_wt_mom: round2(gFood?.a?.[idx]),
        food_wt_yoy: round2(gFood?.y?.[idx]),
        apparel_wt_mom: round2(gApparel?.a?.[idx]),
        apparel_wt_yoy: round2(gApparel?.y?.[idx]),
        comms_wt_mom: round2(gComms?.a?.[idx]),
        comms_wt_yoy: round2(gComms?.y?.[idx]),
        alctob_wt_mom: round2(gAlcTob?.a?.[idx]),
        alctob_wt_yoy: round2(gAlcTob?.y?.[idx]),
      };
      if (ym === currentYm && entry.tuik_mom === null) {
        entry.prelim = true;
      }
      return entry;
    });

    if (Array.isArray(gFood?.alt)) {
      foodSubgroups = gFood.alt
        .filter((s) => s && typeof s.ad === 'string' && typeof s.agirlik === 'number')
        .sort((a, b) => (b.agirlik ?? 0) - (a.agirlik ?? 0))
        .slice(0, 16)
        .map((s) => ({
          name: s.ad,
          weight: round2(s.agirlik),
          mom: round2(s.aylik),
          yoy: round2(s.yillik),
          yoy_contrib: round2(s.katkiY),
        }));
    }

    apparelSubgroupsMonthly = extractWebTufeSubgroupMonthly(gApparel, periodsYm, 5);
    alctobSubgroupsMonthly = extractWebTufeSubgroupMonthly(gAlcTob, periodsYm);
    commsSubgroupsMonthly = extractWebTufeSubgroupMonthly(gComms, periodsYm);
  } else {
    // Graceful HTML/title fallback if RSC payload layout ever changes
    const homeText = homeRes.ok ? stripHtml(homeRes.text) : '';
    const basketText = basketRes.ok ? stripHtml(basketRes.text) : '';
    const combinedText = `${homeText} ${basketText}`.trim();

    const periodMatch = combinedText.match(
      /\b(Ocak|Şubat|Mart|Nisan|Mayıs|Haziran|Temmuz|Ağustos|Eylül|Ekim|Kasım|Aralık)\s+(202\d)\b/i
    );
    period = periodMatch ? `${periodMatch[1]} ${periodMatch[2]}` : null;

    monthlyPct =
      (pageTitle && extractPercentNear(pageTitle, /ayl[ıi]k(?:\s+enflasyon|\s+t[üu]fe)?/i, -20, 50)) ??
      extractPercentNear(combinedText, /ayl[ıi]k(?:\s+enflasyon|\s+t[üu]fe)?/i, -20, 50);
    annualPct =
      (pageTitle && extractPercentNear(pageTitle, /y[ıi]ll[ıi]k(?:\s+enflasyon|\s+t[üu]fe)?/i, -30, 300)) ??
      extractPercentNear(combinedText, /y[ıi]ll[ıi]k(?:\s+enflasyon|\s+t[üu]fe)?/i, -30, 300);
  }

  const hasParsedMetrics = monthlyPct !== null || annualPct !== null || monthlySeries.length > 0;

  return {
    status: hasParsedMetrics ? 'ok' : 'partial',
    data: {
      urls_checked: urls,
      http_status: httpStatus,
      last_modified: homeRes.headers.lastModified || basketRes.headers.lastModified,
      page_title: pageTitle,
      parser_mode: basketPayload ? 'next_rsc_json' : 'html_fallback',
      headline: {
        period,
        period_ym: periodYm,
        monthly_pct: monthlyPct,
        annual_pct: annualPct,
        prelim: periodYm === currentYm && !tuikMonthlyMap.has(periodYm),
      },
      main_groups: mainGroups,
      main_groups_monthly: mainGroupsMonthly,
      monthly_series: monthlySeries,
      food_subgroups: foodSubgroups,
      subgroup_monthly_series: basketPayload
        ? {
            apparel: apparelSubgroupsMonthly,
            alctob: alctobSubgroupsMonthly,
            comms: commsSubgroupsMonthly,
          }
        : null,
      parser_diagnostics: {
        homepage_flight_lines: homeFlightLines.length,
        basket_flight_lines: basketFlightLines.length,
        basket_payload_found: Boolean(basketPayload),
        tuik_rows: Array.isArray(tuikRows) ? tuikRows.length : 0,
      },
      note: hasParsedMetrics
        ? null
        : `Web TÜFE sayfası erişilebilir ama başlık metrikleri ayrıştırılamadı (RSC flight satırları: ana=${homeFlightLines.length}, sepet=${basketFlightLines.length}; sepet payload=${basketPayload ? 'var' : 'yok'}; TÜİK satırı=${Array.isArray(tuikRows) ? tuikRows.length : 0}). HTML/RSC seçicileri değişmiş olabilir: ${urls.join(', ')}`,
    },
  };
}

// ---------------------------------------------------------------------------
// Source 2: Çatı Açık Büfe — Hacettepe / Parlar (https://www.caticafe.com/hacettepe/)
// ---------------------------------------------------------------------------

export function extractPriceNearKeyword(text, keywordRe, minPrice = 15, maxPrice = 500) {
  const globalRe = new RegExp(keywordRe.source, keywordRe.flags.includes('g') ? keywordRe.flags : `${keywordRe.flags}g`);
  let match;
  while ((match = globalRe.exec(text)) !== null) {
    // Prefer prices right after the keyword (e.g. "Açık büfe yemek fiyatları 100 gr 67,50 TL")
    const forward = text.slice(match.index, Math.min(text.length, match.index + match[0].length + 90));
    const priceMatch =
      forward.match(/(\d{2,3}(?:[.,]\d{1,2})?)\s*(?:TL|₺)/i) ||
      forward.match(/(?:TL|₺)\s*(\d{2,3}(?:[.,]\d{1,2})?)/i);
    if (priceMatch) {
      const val = parseTurkishNumber(priceMatch[1]);
      if (val !== null && val >= minPrice && val <= maxPrice) {
        return val;
      }
    }
  }
  return null;
}

async function collectCatiAcikBufe() {
  // Scope strictly to Hacettepe branch pages so another branch/homepage promo never leaks into the index.
  const candidates = [
    'https://www.caticafe.com/hacettepe/',
    'https://caticafe.com/hacettepe/',
  ];
  let blockedAttempt = null;
  let lastHttpStatus = null;
  let parsedData = null;
  const errors = [];
  const candidateResults = [];

  for (const url of candidates) {
    const attempt = await fetchResource(url);
    lastHttpStatus = attempt.status ?? lastHttpStatus;
    candidateResults.push({
      url: attempt.finalUrl || url,
      http_status: attempt.status,
      ok: attempt.ok,
      blocked: attempt.blocked,
      error: attempt.error,
    });
    if (attempt.blocked) {
      blockedAttempt = blockedAttempt || attempt;
      continue;
    }
    if (!attempt.ok) {
      errors.push(`${url}: ${attempt.error}`);
      continue;
    }

    const text = stripHtml(attempt.text);
    const mealPrice =
      extractPriceNearKeyword(text, /a[çc][ıi]k\s+b[üu]fe\s+yemek\s+fiyatlar[ıi]?/i) ??
      extractPriceNearKeyword(text, /(?:a[çc][ıi]k\s+b[üu]fe\s+yemek|yemek\s+fiyat)/i);
    const brunchPrice =
      extractPriceNearKeyword(text, /a[çc][ıi]k\s+b[üu]fe\s+brunch\s+fiyatlar[ıi]?/i) ??
      extractPriceNearKeyword(text, /(?:brunch\s+fiyat|kahvalt[ıi]\s+fiyat|brunch)/i);

    const priceMentions = [];
    const seenMentions = new Set();
    const mentionRe = /(.{0,40}(?:\d{2,3}(?:[.,]\d{1,2})?\s*(?:TL|₺)|(?:TL|₺)\s*\d{2,3}(?:[.,]\d{1,2})?).{0,35})/gi;
    let m;
    while ((m = mentionRe.exec(text)) !== null && priceMentions.length < 8) {
      const snippet = m[1].replace(/\s+/g, ' ').trim();
      if (!seenMentions.has(snippet)) {
        seenMentions.add(snippet);
        priceMentions.push(snippet);
      }
    }

    parsedData = {
      url: attempt.finalUrl,
      http_status: attempt.status,
      last_modified: attempt.headers.lastModified,
      unit: 'TRY/100g',
      meal_100g_try: mealPrice,
      brunch_100g_try: brunchPrice,
      price_mentions: priceMentions,
      candidates: candidateResults,
    };

    if (mealPrice !== null || brunchPrice !== null) break;
  }

  // Prefer any HTTP 200 parsed attempt over a later candidate's WAF block
  if (!parsedData && blockedAttempt) {
    return {
      status: 'blocked',
      data: {
        url: blockedAttempt.finalUrl,
        http_status: blockedAttempt.status,
        reason: blockedAttempt.error,
        candidates: candidateResults,
      },
    };
  }

  if (!parsedData) {
    return {
      status: 'error',
      data: {
        urls_tried: candidates,
        http_status: lastHttpStatus,
        errors,
        candidates: candidateResults,
      },
    };
  }

  const parsedAny = parsedData.meal_100g_try !== null || parsedData.brunch_100g_try !== null;
  return {
    status: parsedAny ? 'ok' : 'partial',
    data: parsedData,
  };
}

// ---------------------------------------------------------------------------
// Source 3: Atatepe Cafe — FineDine Live QR Menu
// (https://qr.finedinemenu.com/atatepe-or-cafe/menu/611e6a2a4559c2001720b5ab)
// ---------------------------------------------------------------------------

const ATATEPE_MENU_ID = '611e6a2a4559c2001720b5ab';
const ATATEPE_MENU_URL = `https://qr.finedinemenu.com/atatepe-or-cafe/menu/${ATATEPE_MENU_ID}`;

const ATATEPE_TRACKED_ITEMS = [
  { key: 'mercimek_corbasi', id: '64df2d304b168d001483f0e3', nameRe: /^mercimek\s+[çc]orba/i, unit: 'TRY/kase' },
  { key: 'ev_yemegi_tavuk_sote_200g', id: '62446a107a784a0015912b3d', nameRe: /^tavuk\s+sote$/i, unit: 'TRY/200g' },
  { key: 'meze_rus_salatasi_200g', id: '6143753fd0041a0015e259f9', nameRe: /^rus\s+salatas[ıi]$/i, unit: 'TRY/200g' },
  { key: 'pilav_ustu_kurufasulye', id: '62760a0ed78afb00158b5679', nameRe: /pilav\s+[üu]st[üu]\s+kuru/i, unit: 'TRY/tabak' },
  { key: 'pilav_ustu_tavuk', id: '6229c13d2be06800154f55b8', nameRe: /^pilav\s+[üu]st[üu]\s+tavuk$/i, unit: 'TRY/tabak' },
  { key: 'hacettepe_crossfit_menu', id: '68b6e4c9bf77ed6a4d836cdf', nameRe: /hacettepe\s+crossfit/i, unit: 'TRY/menü' },
  { key: 'izgara_tavuk_gogus_200g', id: '68b6e731bd5137d5741bc93a', nameRe: /^izgara\s+tavuk\s+g[öo][ğg][üu]s$/i, unit: 'TRY/200g' },
  { key: 'izgara_hindi_gogus_150g', id: '68b6e7c3b2953811d1053fa3', nameRe: /^izgara\s+hindi\s+g[öo][ğg][üu]s$/i, unit: 'TRY/150g' },
  { key: 'tavuk_burger', id: '63dbb738b1643600153a84a5', nameRe: /^tavuk\s+burger$/i, unit: 'TRY/porsiyon' },
  { key: 'atatepe_hamburger', id: '611fa5f8e6f6140015676d98', nameRe: /^atatepe\s+hamburger$/i, unit: 'TRY/porsiyon' },
  { key: 'margarita_pizza', id: '6124b4a0ae904600151e46e6', nameRe: /^margarita\s+pizza$/i, unit: 'TRY/adet' },
  { key: 'lahmacun', id: '6125055ab1ea220015c62e36', nameRe: /^lahmacun/i, unit: 'TRY/adet' },
  { key: 'kasarli_tost', id: '61250407b1ea220015c62daa', nameRe: /^ka[şs]arl[ıi]\s+tost$/i, unit: 'TRY/adet' },
  { key: 'sandvic_kasarli_tost', id: '6356c2295b28570015431100', nameRe: /sandvi[çc]\s+ekme[ğg]inde\s+ka[şs]arl[ıi]\s+tost/i, unit: 'TRY/adet' },
  { key: 'costa_filtre_kahve', id: '611fad2ae6f6140015677ec1', nameRe: /^filter\s+coffee/i, unit: 'TRY/fincan' },
  { key: 'costa_caffe_latte', id: '611fad3fe6f6140015677ed0', nameRe: /^caff[eé]\s+latte/i, unit: 'TRY/fincan' },
  { key: 'turk_kahvesi', id: '611fac3be6f6140015677d96', nameRe: /^t[üu]rk\s+kahvesi$/i, unit: 'TRY/fincan' },
  { key: 'double_cay', id: '611faff6e6f614001567808f', nameRe: /^double\s+[çc]ay$/i, unit: 'TRY/bardak' },
  { key: 'su_500ml', id: '611faa3ae6f6140015677cff', nameRe: /^su\s+0\.?5\s*lt$/i, unit: 'TRY/0.5L' },
];

function computeMedian(values) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  const med = sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
  return Math.round(med * 100) / 100;
}

/**
 * @param {string} html
 * @param {string} menuId
 * @param {Record<string, number> | null} [diagnostics]
 * @returns {any[] | null}
 */
export function extractFineDineFlatList(html, menuId, diagnostics = null) {
  const lines = extractNextFlightLines(html, diagnostics);
  const targetLine = lines.find((line) => line.includes('flatListState') && line.includes(menuId));
  if (!targetLine) return null;

  const colonIdx = targetLine.indexOf(':');
  if (colonIdx < 0) return null;

  let parsed;
  try {
    parsed = JSON.parse(targetLine.slice(colonIdx + 1));
  } catch {
    return null;
  }

  // Locate flatListState recursively so Next.js tree depth changes don't break parsing
  function findFlatList(node) {
    if (!node || typeof node !== 'object') return null;
    if (node.flatListState && node.flatListState[menuId]?.data) {
      return node.flatListState[menuId].data;
    }
    if (Array.isArray(node)) {
      for (const el of node) {
        const found = findFlatList(el);
        if (found) return found;
      }
      return null;
    }
    for (const val of Object.values(node)) {
      const found = findFlatList(val);
      if (found) return found;
    }
    return null;
  }

  return findFlatList(parsed);
}

async function collectAtatepeCafe() {
  const res = await fetchResource(ATATEPE_MENU_URL);

  if (res.blocked) {
    return {
      status: 'blocked',
      data: { url: res.finalUrl, http_status: res.status, reason: res.error },
    };
  }

  if (!res.ok) {
    return {
      status: 'error',
      data: { url: ATATEPE_MENU_URL, http_status: res.status, error: res.error },
    };
  }

  const dataMap = extractFineDineFlatList(res.text, ATATEPE_MENU_ID);
  if (!dataMap || !Array.isArray(dataMap[ATATEPE_MENU_ID])) {
    return {
      status: 'partial',
      data: {
        url: res.finalUrl,
        http_status: res.status,
        page_title: extractTitle(res.text),
        note: `FineDine sayfası erişilebilir ama flatListState menü payload'u bulunamadı (menu_id=${ATATEPE_MENU_ID}, url=${res.finalUrl}). HTML/Next.js yapısı değişmiş olabilir.`,
      },
    };
  }

  const rootNodes = dataMap[ATATEPE_MENU_ID];
  const allItems = [];
  const categorySummary = [];

  for (const cat of rootNodes) {
    const children = dataMap[cat._id];
    if (!Array.isArray(children) || children.length === 0) continue;
    const categoryName = (cat.name?.tr || cat.name?.en || '').replace(/\s+/g, ' ').trim();
    const catPrices = [];

    const collectChildren = (nodes) => {
      for (const node of nodes) {
        const subChildren = dataMap[node._id];
        if (Array.isArray(subChildren) && subChildren.length > 0) {
          collectChildren(subChildren);
          continue;
        }
        if (node.type !== 'item' || node.published === false) continue;
        const itemName = (node.name?.tr || node.name?.en || '').replace(/\s+/g, ' ').trim();
        const prices = Array.isArray(node.prices)
          ? node.prices
              .map((p) => ({
                value: typeof p?.value === 'number' ? p.value : parseTurkishNumber(p?.value),
                definition: (p?.definition?.tr || p?.definition?.en || '').trim() || null,
              }))
              .filter((p) => p.value !== null && p.value > 0)
          : [];

        if (!itemName || prices.length === 0) continue;
        const basePrice = prices[0].value;
        catPrices.push(basePrice);
        allItems.push({
          id: node._id,
          category: categoryName,
          name: itemName,
          price_try: basePrice,
          all_prices: prices,
          available: node.is_available !== false && !node.soldout,
        });
      }
    };

    collectChildren(children);
    if (catPrices.length > 0) {
      const mean = Math.round((catPrices.reduce((a, b) => a + b, 0) / catPrices.length) * 100) / 100;
      categorySummary.push({
        category: categoryName,
        item_count: catPrices.length,
        median_try: computeMedian(catPrices),
        mean_try: mean,
      });
    }
  }

  const byId = new Map(allItems.map((it) => [it.id, it]));
  const trackedItems = {};
  let trackedMatched = 0;

  for (const spec of ATATEPE_TRACKED_ITEMS) {
    const found = byId.get(spec.id) || allItems.find((it) => spec.nameRe.test(it.name));
    if (found) {
      trackedMatched += 1;
      trackedItems[spec.key] = {
        id: found.id,
        name: found.name,
        category: found.category,
        price_try: found.price_try,
        unit: spec.unit,
        available: found.available,
        ...(found.all_prices.length > 1
          ? { variants: found.all_prices.slice(0, 4).map((p) => ({ value: p.value, label: p.definition })) }
          : {}),
      };
    }
  }

  const parseGramsFromLabel = (label) => {
    if (!label) return null;
    const m = String(label).match(/(\d{2,4})\s*(?:gr|g)\b/i);
    if (!m) return null;
    const g = Number.parseInt(m[1], 10);
    return g >= 50 && g <= 2000 ? g : null;
  };

  const evYemegiKgRates = [];
  const mezeKgRates = [];
  for (const it of allItems) {
    for (const p of it.all_prices) {
      const g = parseGramsFromLabel(p.definition);
      if (!g) continue;
      const perKg = Math.round((p.value / (g / 1000)) * 100) / 100;
      if (it.category === 'Ev Yemekleri') evYemegiKgRates.push(perKg);
      if (it.category === 'Meze ve Zeytinyağlılar' && perKg >= 300) mezeKgRates.push(perKg);
    }
  }

  const computeMaxGramPerKg = (item) => {
    if (!item) return null;
    let best = null;
    for (const p of item.all_prices) {
      const g = parseGramsFromLabel(p.definition);
      if (g && (!best || g > best.grams)) {
        best = { grams: g, price_try: p.value, per_kg_try: Math.round((p.value / (g / 1000)) * 100) / 100 };
      }
    }
    return best;
  };

  const tavukItem = byId.get('68b6e731bd5137d5741bc93a') || allItems.find((it) => /^izgara\s+tavuk\s+g[öo][ğg][üu]s$/i.test(it.name));
  const hindiItem = byId.get('68b6e7c3b2953811d1053fa3') || allItems.find((it) => /^izgara\s+hindi\s+g[öo][ğg][üu]s$/i.test(it.name));

  const perKgSummary = {
    ev_yemegi_acik_bufe_kg_try: computeMedian(evYemegiKgRates),
    ev_yemegi_gram_samples: evYemegiKgRates.length,
    meze_zeytinyagli_kg_try: computeMedian(mezeKgRates),
    meze_gram_samples: mezeKgRates.length,
    izgara_tavuk_gogus_max_tier: computeMaxGramPerKg(tavukItem),
    izgara_hindi_gogus_max_tier: computeMaxGramPerKg(hindiItem),
  };

  const allBasePrices = allItems.map((it) => it.price_try);
  return {
    status: allItems.length > 0 && trackedMatched > 0 ? 'ok' : 'partial',
    data: {
      url: res.finalUrl,
      http_status: res.status,
      menu_id: ATATEPE_MENU_ID,
      total_categories: categorySummary.length,
      total_priced_items: allItems.length,
      overall_median_try: computeMedian(allBasePrices),
      per_kg_summary: perKgSummary,
      tracked_matched: trackedMatched,
      tracked_total: ATATEPE_TRACKED_ITEMS.length,
      tracked_items: trackedItems,
      category_summary: categorySummary,
    },
  };
}

// ---------------------------------------------------------------------------
// Source 4: Hacettepe SKSDB & HacettepeAtletik (PDF tariff change detector)
// ---------------------------------------------------------------------------

function extractPdfLinks(html, baseUrl) {
  const links = [];
  const seen = new Set();
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  let match;
  while ((match = anchorRe.exec(html)) !== null) {
    const rawHref = decodeHtmlEntities(match[1].trim());
    if (!/\.pdf(?:$|[?#])/i.test(rawHref)) continue;
    let absoluteUrl;
    try {
      absoluteUrl = new URL(rawHref, baseUrl).href;
    } catch {
      continue;
    }
    if (seen.has(absoluteUrl)) continue;
    seen.add(absoluteUrl);
    const label = stripHtml(match[2]).slice(0, 140) || null;
    links.push({ url: absoluteUrl, text: label });
  }
  return links;
}

function extractDatesAndAcademicYears(text) {
  const years = [...new Set(text.match(/\b202\d\s*[-–/]\s*202\d\b/g) || [])].map((y) =>
    y.replace(/\s+/g, '')
  );
  const dates = [...new Set(text.match(/\b\d{2}\.\d{2}\.202\d\b/g) || [])].slice(0, 10);
  return { academic_years_found: years.slice(0, 10), dates_found: dates };
}

function extractHtmlTables(html) {
  if (!html) return [];
  const tables = [];
  const tableRe = /<table\b[\s\S]*?<\/table>/gi;
  let tableMatch;
  while ((tableMatch = tableRe.exec(html)) !== null) {
    const rows = [];
    const rowRe = /<tr\b[\s\S]*?<\/tr>/gi;
    let rowMatch;
    while ((rowMatch = rowRe.exec(tableMatch[0])) !== null) {
      const cells = [];
      const cellRe = /<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi;
      let cellMatch;
      while ((cellMatch = cellRe.exec(rowMatch[0])) !== null) {
        cells.push(
          stripHtml(cellMatch[1])
            .replace(/\u00a0/g, ' ')
            .replace(/\s+/g, ' ')
            .trim()
        );
      }
      if (cells.some((cell) => cell.length > 0)) rows.push(cells);
    }
    if (rows.length > 0) {
      tables.push({ index: tableMatch.index, end: tableRe.lastIndex, rows });
    }
  }
  return tables;
}

function parseTariffCellValue(raw) {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed || /^x$/i.test(trimmed) || /^[-–—]$/.test(trimmed)) return null;
  const value = parseTurkishNumber(trimmed);
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null;
}

const ATLETIK_GROUP_KEYS = [
  [/G[üu]n[üu]birlik\s+Kullan[ıi]m\s+[ÜU]cretleri/i, 'gunubirlik', 'Günübirlik Kullanım'],
  [/H[ÜU]\s+[ÖO][ğg]renci\s+[ÜU]yelik/i, 'ogrenci', 'HÜ Öğrenci'],
  [/H[ÜU]\s+Personel\s+ve\s+Emekli\s+[ÜU]yelik/i, 'personel_emekli', 'HÜ Personel ve Emekli'],
  [/H[ÜU]\s+Mezun\s+[ÜU]yelik/i, 'mezun', 'HÜ Mezun'],
  [/Kamu\s+ve\s+Payda[şs]\s+Kurumlar\s+[ÜU]yelik/i, 'kamu_paydas', 'Kamu ve Paydaş Kurumlar'],
  [/Referans\s+[ÜU]yelik/i, 'referans', 'Referans'],
];

export function extractAtletikTariffTables(html) {
  const rawTables = extractHtmlTables(html);
  if (rawTables.length === 0) return [];

  let currentGroup = null;
  let prevEnd = 0;
  const result = [];

  for (const table of rawTables) {
    const preceding = stripHtml(html.slice(prevEnd, table.index));
    let latestMatch = null;
    for (const [re, key, label] of ATLETIK_GROUP_KEYS) {
      const flags = re.flags.includes('g') ? re.flags : `${re.flags}g`;
      const globalRe = new RegExp(re.source, flags);
      let m;
      while ((m = globalRe.exec(preceding)) !== null) {
        if (!latestMatch || m.index > latestMatch.index) {
          latestMatch = { index: m.index, key, label };
        }
      }
    }
    if (latestMatch) {
      currentGroup = { key: latestMatch.key, label: latestMatch.label };
    }
    prevEnd = table.end;

    const rows = table.rows;
    const headerRow = rows[0] || [];
    const firstHeader = String(headerRow[0] || '')
      .toLocaleLowerCase('tr-TR')
      .replace(/\s+/g, ' ')
      .trim();
    const isDaily = currentGroup?.key === 'gunubirlik' || firstHeader.startsWith('hü öğrenci');
    let membership = null;
    let key = null;
    if (isDaily) {
      key = 'gunubirlik';
    } else {
      if (firstHeader.includes('bireysel')) membership = 'Bireysel';
      else if (firstHeader.includes('aile')) membership = 'Aile';
      if (!currentGroup?.key || !membership) continue;
      key = `${currentGroup.key}_${membership === 'Aile' ? 'aile' : 'bireysel'}`;
    }

    const headers = headerRow.slice(1).map((h) => h || null);
    const packageRows = rows
      .slice(1)
      .map((cells) => ({
        label: cells[0] || '',
        prices: headers.map((_, idx) => parseTariffCellValue(cells[idx + 1])),
      }))
      .filter((row) => row.label || row.prices.some((p) => p !== null));

    if (packageRows.length === 0) continue;
    result.push({
      key,
      group: currentGroup?.label ?? (isDaily ? 'Günübirlik Kullanım' : null),
      membership,
      headers,
      rows: packageRows,
    });
  }

  return result;
}

async function collectHacettepeSksdb() {
  const targets = {
    barinma_ucretleri:
      'https://sksdb.hacettepe.edu.tr/bidbnew/post.php?id=15&title=barinma-birimleri-ucretleri',
    sksdb_home: 'https://sksdb.hacettepe.edu.tr/',
    atletik: 'https://atletik.hacettepe.edu.tr/',
    atletik_ucretleri: 'https://atletik.hacettepe.edu.tr/uyelik-tipi/uyelik-ucretleri',
  };

  const [barinmaRes, sksdbHomeRes, atletikRes, atletikUcretRes] = await Promise.all([
    fetchResource(targets.barinma_ucretleri),
    fetchResource(targets.sksdb_home),
    fetchResource(targets.atletik),
    fetchResource(targets.atletik_ucretleri),
  ]);

  if (barinmaRes.blocked && atletikRes.blocked && atletikUcretRes.blocked) {
    return {
      status: 'blocked',
      data: {
        http_status: {
          barinma: barinmaRes.status,
          atletik: atletikRes.status,
          atletik_ucretleri: atletikUcretRes.status,
        },
        reason: barinmaRes.error || atletikRes.error || atletikUcretRes.error,
      },
    };
  }

  if (!barinmaRes.ok && !atletikRes.ok && !atletikUcretRes.ok) {
    return {
      status: 'error',
      data: {
        http_status: {
          barinma: barinmaRes.status,
          atletik: atletikRes.status,
          atletik_ucretleri: atletikUcretRes.status,
        },
        errors: [barinmaRes.error, atletikRes.error, atletikUcretRes.error].filter(Boolean),
      },
    };
  }

  const summarizePage = (res) => {
    if (!res.ok) {
      return {
        url: res.finalUrl,
        http_status: res.status,
        error: res.error,
        pdf_links: [],
        academic_years_found: [],
        dates_found: [],
      };
    }
    const text = stripHtml(res.text);
    const pdfLinks = extractPdfLinks(res.text, res.finalUrl);
    const { academic_years_found, dates_found } = extractDatesAndAcademicYears(text);
    return {
      url: res.finalUrl,
      http_status: res.status,
      title: extractTitle(res.text),
      last_modified: res.headers.lastModified,
      etag: res.headers.etag,
      academic_years_found,
      dates_found,
      pdf_links: pdfLinks.slice(0, 20),
    };
  };

  const atletikTariffTables = atletikUcretRes.ok
    ? extractAtletikTariffTables(atletikUcretRes.text)
    : [];

  const extractYemekhaneAnnouncements = (html, baseUrl) => {
    if (!html) return [];
    const items = [];
    const seen = new Set();
    const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
    let m;
    while ((m = anchorRe.exec(html)) !== null) {
      const rawHref = decodeHtmlEntities(m[1].trim());
      const label = stripHtml(m[2]).slice(0, 140);
      const combined = `${rawHref} ${label}`;
      if (!/(?:yemek|yemekhane|rezervasyon|kahvalt[ıi]|beslenme|[üu]cret|tarife)/i.test(combined)) continue;
      if (/menu|liste\.php|yemek-listesi/i.test(rawHref)) continue;
      let href;
      try {
        href = new URL(rawHref, baseUrl).href;
      } catch {
        continue;
      }
      if (!href.includes('sksdb.hacettepe.edu.tr/bidbnew/post.php')) continue;
      if (seen.has(href)) continue;
      seen.add(href);
      items.push({ url: href, text: label || null });
    }
    return items.slice(0, 10);
  };

  const yemekhaneAnnouncements = sksdbHomeRes.ok
    ? extractYemekhaneAnnouncements(sksdbHomeRes.text, sksdbHomeRes.finalUrl)
    : [];

  const pages = {
    barinma_ucretleri: summarizePage(barinmaRes),
    sksdb_yemekhane_duyurulari: {
      url: sksdbHomeRes.finalUrl,
      http_status: sksdbHomeRes.status,
      announcements: yemekhaneAnnouncements,
    },
    atletik: summarizePage(atletikRes),
    atletik_ucretleri: {
      ...summarizePage(atletikUcretRes),
      tariff_tables: atletikTariffTables,
    },
  };

  // Probe HEAD metadata on up to 4 priority tariff PDFs to detect silent replacements
  const allPdfs = [...pages.barinma_ucretleri.pdf_links, ...pages.atletik.pdf_links];
  const tariffKeywordRe = /ucret|ücret|tarife|fiyat|barinma|yurt|havuz|fitness|konukevi|202\d/i;
  const priorityPdfs = [
    ...allPdfs.filter((p) => tariffKeywordRe.test(`${p.url} ${p.text || ''}`)),
    ...allPdfs.filter((p) => !tariffKeywordRe.test(`${p.url} ${p.text || ''}`)),
  ].slice(0, 4);

  const pdfMetadata = await Promise.all(
    priorityPdfs.map(async (pdf) => {
      const head = await fetchResource(pdf.url, { method: 'HEAD' });
      return {
        url: pdf.url,
        text: pdf.text,
        http_status: head.status,
        last_modified: head.headers.lastModified,
        content_length: head.headers.contentLength ? Number(head.headers.contentLength) : null,
        etag: head.headers.etag,
      };
    })
  );

  const hasUsefulData =
    allPdfs.length > 0 ||
    atletikTariffTables.length > 0 ||
    pages.barinma_ucretleri.academic_years_found.length > 0 ||
    pages.atletik.academic_years_found.length > 0 ||
    pages.atletik_ucretleri.academic_years_found.length > 0;

  return {
    status: hasUsefulData ? 'ok' : 'partial',
    data: {
      pages,
      pdf_metadata: pdfMetadata,
    },
  };
}

// ---------------------------------------------------------------------------
// Source 3b: ÖSYM Sınav Ücretleri (official guide PDF registry)
// ---------------------------------------------------------------------------

const OSYM_GUIDES = [
  { key: 'kpss2023', title: '2023-KPSS Lisans Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2023/KPSS/b-kilavuz16052023.pdf' },
  { key: 'kpss2024', title: '2024-KPSS Lisans Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2024/KPSS/bkilavuz_26062024.pdf' },
  { key: 'kpss2025', title: '2025-KPSS Lisans Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2025/KPSS/LISANS/kilavuz_d26062025.pdf' },
  { key: 'kpss2026', title: '2026-KPSS Lisans Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2026/KPSS/LISANS/kilavuz_Ld01072026.pdf' },
  { key: 'kpss_on2024', title: '2024-KPSS Ön Lisans Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2024/KPSS/ONL/kilavuz_old13062024.pdf' },
  { key: 'kpss_on2026', title: '2026-KPSS Ön Lisans Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/web/2026/8/basvuru-kilavuzu-fqs59p-13083438.pdf' },
  { key: 'ales2023', title: '2023-ALES/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2023/ALES-1/kilavuz03032023.pdf' },
  { key: 'ales2024', title: '2024-ALES/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2024/ALES-1/kilavuz_df01032024.pdf' },
  { key: 'ales2025', title: '2025-ALES/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2025/ALES-1/kilavuz_alsd19022025.pdf' },
  { key: 'ales2026', title: '2026-ALES/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2026/ALES-1/kilavuz_b25032026.pdf' },
  { key: 'yds2023', title: '2023-YDS/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2023/YDS-1/bkilavuz08032023.pdf' },
  { key: 'yds2024', title: '2024-YDS/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2024/YDS-1/kilavuz-ydd07022024.pdf' },
  { key: 'yds2025', title: '2025-YDS/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2025/YDS-1/kilavuz_yd1d22012025.pdf' },
  { key: 'yds2026', title: '2026-YDS/1 Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2026/YDS-1/kilavuz_yd1d18022026.pdf' },
  { key: 'yks2023', title: '2023-YKS Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2023/YKS/kilavuz_30032023.pdf' },
  { key: 'yks2024', title: '2024-YKS Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2024/YKS/kilavuz_d23052024.pdf' },
  { key: 'yks2025', title: '2025-YKS Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2025/YKS/kilavuz11062025.pdf' },
  { key: 'yks2026', title: '2026-YKS Başvuru Kılavuzu', url: 'https://dokuman.osym.gov.tr/pdfdokuman/2026/YKS/basvuru_kilavuz06022026.pdf' },
];

async function mapWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex;
      nextIndex += 1;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

async function collectOsymFees() {
  const guides = await mapWithConcurrency(OSYM_GUIDES, 4, async (guide) => {
    const head = await fetchResource(guide.url, { method: 'HEAD' });
    return {
      key: guide.key,
      title: guide.title,
      url: guide.url,
      http_status: head.status,
      content_type: head.headers.contentType,
      content_length: head.headers.contentLength ? Number(head.headers.contentLength) : null,
      last_modified: head.headers.lastModified,
      reachable: head.ok,
      error: head.error,
    };
  });

  const reachableCount = guides.filter((g) => g.reachable).length;
  const blockedCount = guides.filter((g) => g.error?.includes('Bot/WAF')).length;
  const registryPointsCount = OSYM_FEE_REGISTRY.reduce(
    (sum, entry) => sum + (Array.isArray(entry.schedule) ? entry.schedule.length : 0),
    0
  );

  let status = 'ok';
  if (reachableCount === 0) {
    status = blockedCount === OSYM_GUIDES.length ? 'blocked' : 'error';
  } else if (reachableCount < OSYM_GUIDES.length) {
    status = 'partial';
  }

  return {
    status,
    data: {
      guides_checked: guides.length,
      guides_reachable: reachableCount,
      guides: guides.map(({ error, ...rest }) => (error ? { ...rest, error } : rest)),
      // Compact registry summary (full static schedule lives in scripts/lib/tracked_specs.mjs)
      registry_source: 'scripts/lib/tracked_specs.mjs',
      registry_item_count: OSYM_FEE_REGISTRY.length,
      registry_points_count: registryPointsCount,
      parser_mode: 'official_pdf_registry',
      note:
        'ÖSYM kılavuzları PDF olduğundan ücretler scripts/lib/tracked_specs.mjs içinde doğrulanmış kayıt olarak tutulur; toplayıcı her kılavuz bağlantısının erişilebilirliğini ve PDF meta verisini denetler.',
    },
  };
}

// ---------------------------------------------------------------------------
// Source 4: Ofiss Kırtasiye / Ofisgross (https://www.ofisgross.com.tr/)
// ---------------------------------------------------------------------------

function extractEcommerceProductsFromHtml(html, baseUrl, limit = 5) {
  const fromJsonLd = extractProductsFromJsonLd(extractJsonLdBlocks(html), baseUrl);
  if (fromJsonLd.length > 0) return fromJsonLd.slice(0, limit);

  const products = [];
  const seen = new Set();

  // Pattern A: common Turkish e-commerce product title + price proximity in HTML blocks
  const cardRe =
    /<a\b[^>]*href=["']([^"']+)["'][^>]*title=["']([^"']{4,120})["'][^>]*>[\s\S]{0,600}?(\d{1,3}(?:\.\d{3})*(?:,\d{1,2})?)\s*(?:TL|₺)/gi;
  let match;
  while ((match = cardRe.exec(html)) !== null && products.length < limit) {
    const name = decodeHtmlEntities(match[2]).replace(/\s+/g, ' ').trim();
    const price = parseTurkishNumber(match[3]);
    if (!name || price === null || price <= 0 || price > 100_000) continue;
    const key = `${name.toLowerCase()}|${price}`;
    if (seen.has(key)) continue;
    seen.add(key);

    let url = null;
    try {
      url = new URL(decodeHtmlEntities(match[1]), baseUrl).href;
    } catch {
      url = null;
    }
    products.push({ name, price_try: price, currency: 'TRY', url });
  }

  // Pattern B: itemprop="name" / itemprop="price" microdata
  if (products.length === 0) {
    const microRe =
      /itemprop=["']name["'][^>]*>([^<]{3,120})<[\s\S]{0,500}?itemprop=["']price["'][^>]*(?:content=["']([^"']+)["']|>([^<]+)<)/gi;
    while ((match = microRe.exec(html)) !== null && products.length < limit) {
      const name = decodeHtmlEntities(match[1]).replace(/\s+/g, ' ').trim();
      const price = parseTurkishNumber(match[2] || match[3]);
      if (!name || price === null || price <= 0 || price > 100_000) continue;
      const key = `${name.toLowerCase()}|${price}`;
      if (seen.has(key)) continue;
      seen.add(key);
      products.push({ name, price_try: price, currency: 'TRY', url: baseUrl });
    }
  }

  return products;
}

const OFISGROSS_CATEGORY_TARGETS = [
  { key: 'fotokopi_kagitlari', url: 'https://www.ofisgross.com.tr/kategori/fotokopi-kagitlari' },
  { key: 'defterler', url: 'https://www.ofisgross.com.tr/kategori/defterler' },
  { key: 'tukenmez_kalemler', url: 'https://www.ofisgross.com.tr/kategori/tukenmez-kalemler' },
];

function normalizeTrLower(value) {
  return String(value || '')
    .toLocaleLowerCase('tr-TR')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractOfisgrossCategoryProducts(html, baseUrl, limit = 40) {
  if (!html) return [];
  // Scope strictly to <main>...</main> to avoid header mega-menu and footer promotional banners
  const raw = String(html);
  const mainIdx = raw.search(/<main\b/i);
  let scopedHtml = mainIdx >= 0 ? raw.slice(mainIdx) : raw;
  const mainEndIdx = scopedHtml.search(/<\/main>/i);
  if (mainEndIdx >= 0) {
    scopedHtml = scopedHtml.slice(0, mainEndIdx);
  }
  return extractEcommerceProductsFromHtml(scopedHtml, baseUrl, limit).filter(
    (p) => !/akrilik\s+boya/i.test(normalizeTrLower(p.name))
  );
}

// ---------------------------------------------------------------------------
// Multi-SKU Jevons Elementary Baskets (matched-sample geometric mean)
// ---------------------------------------------------------------------------

function normalizeElementarySkuKey(item) {
  if (item?.key && String(item.key).trim()) return String(item.key).trim();
  if (item?.id && String(item.id).trim()) return `id:${String(item.id).trim()}`;
  if (item?.url && String(item.url).trim()) {
    try {
      const pathname = new URL(String(item.url)).pathname.replace(/\/+$/, '').toLowerCase();
      if (pathname && pathname !== '/' && pathname !== '/arama') {
        return `url:${pathname}`;
      }
    } catch {
      // fall through to normalized product name
    }
  }
  const name = normalizeTrLower(item?.name).replace(/[^a-z0-9çğıöşüâîû]+/gi, ' ').trim();
  return name ? `name:${name}` : '';
}

/**
 * Computes a matched-sample Jevons (geometric mean) elementary price relative
 * between two SKU snapshots (prevItems -> currItems).
 *
 * Only SKUs present in both periods with positive finite prices are matched,
 * preventing composition bias when individual products go out of stock or new
 * SKUs appear. Extreme single-SKU outliers outside [minRatio, maxRatio] are
 * excluded from the geometric mean and counted in `excluded_outliers`.
 */
export function computeJevonsElementaryIndex(
  prevItems,
  currItems,
  { minRatio = 0.4, maxRatio = 2.5 } = {}
) {
  const prevMap = new Map();
  for (const it of Array.isArray(prevItems) ? prevItems : []) {
    const key = normalizeElementarySkuKey(it);
    const price = Number(it?.price_try);
    if (!key || !Number.isFinite(price) || price <= 0) continue;
    if (!prevMap.has(key)) prevMap.set(key, price);
  }

  const currMap = new Map();
  for (const it of Array.isArray(currItems) ? currItems : []) {
    const key = normalizeElementarySkuKey(it);
    const price = Number(it?.price_try);
    if (!key || !Number.isFinite(price) || price <= 0) continue;
    if (!currMap.has(key)) currMap.set(key, price);
  }

  let logRatioSum = 0;
  let matchedCount = 0;
  let excludedOutliers = 0;

  for (const [key, currPrice] of currMap.entries()) {
    const prevPrice = prevMap.get(key);
    if (prevPrice === undefined) continue;
    const ratio = currPrice / prevPrice;
    if (!Number.isFinite(ratio) || ratio < minRatio || ratio > maxRatio) {
      excludedOutliers += 1;
      continue;
    }
    logRatioSum += Math.log(ratio);
    matchedCount += 1;
  }

  if (matchedCount === 0) {
    return {
      matched_count: 0,
      excluded_outliers: excludedOutliers,
      prev_count: prevMap.size,
      curr_count: currMap.size,
      relative: null,
      pct_change: null,
    };
  }

  const relative = Math.exp(logRatioSum / matchedCount);
  const pctChange = (relative - 1) * 100;
  return {
    matched_count: matchedCount,
    excluded_outliers: excludedOutliers,
    prev_count: prevMap.size,
    curr_count: currMap.size,
    relative: Number(relative.toFixed(6)),
    pct_change: Number(pctChange.toFixed(2)),
  };
}

/**
 * Groups scraped store products into multi-SKU elementary baskets so that
 * daily snapshots retain cross-SKU price distributions (median & geometric
 * mean) and matched-sample SKU keys immune to single-SKU stockouts.
 */
/**
 * @param {any[]} products
 * @param {any[]} basketSpecs
 * @param {{ maxItemsPerBasket?: number }} [options]
 * @returns {Record<string, any>}
 */
export function buildElementaryBaskets(
  products,
  basketSpecs,
  { maxItemsPerBasket = 25 } = {}
) {
  const list = Array.isArray(products) ? products : [];
  /** @type {Record<string, any>} */
  const baskets = {};

  for (const spec of Array.isArray(basketSpecs) ? basketSpecs : []) {
    const matched = [];
    const seenKeys = new Set();

    for (const p of list) {
      if (!p || typeof p.name !== 'string') continue;
      if (p.in_stock === false) continue;
      const price = Number(p.price_try);
      if (!Number.isFinite(price) || price <= 0) continue;
      const normName = normalizeTrLower(p.name);
      if (!spec.re.test(normName)) continue;
      if (spec.excludeRe && spec.excludeRe.test(normName)) continue;

      const key = normalizeElementarySkuKey(p);
      if (!key || seenKeys.has(key)) continue;
      seenKeys.add(key);

      matched.push({
        key,
        name: p.name,
        price_try: Number(price.toFixed(2)),
      });
    }

    // Sort deterministically by key (NOT by price) so maxItemsPerBasket never introduces upward price truncation bias
    matched.sort((a, b) => a.key.localeCompare(b.key));
    const prices = matched.map((m) => m.price_try).sort((a, b) => a - b);
    let medianTry = null;
    let geomMeanTry = null;
    if (prices.length > 0) {
      const mid = Math.floor(prices.length / 2);
      medianTry =
        prices.length % 2 === 1
          ? prices[mid]
          : Number(((prices[mid - 1] + prices[mid]) / 2).toFixed(2));
      const logSum = prices.reduce((acc, v) => acc + Math.log(v), 0);
      geomMeanTry = Number(Math.exp(logSum / prices.length).toFixed(2));
    }

    baskets[spec.basketId] = {
      sample_count: matched.length,
      median_try: medianTry,
      geom_mean_try: geomMeanTry,
      min_try: prices.length > 0 ? prices[0] : null,
      max_try: prices.length > 0 ? prices[prices.length - 1] : null,
      items: matched.slice(0, maxItemsPerBasket),
    };
  }

  return baskets;
}

export const OFISGROSS_ELEMENTARY_BASKETS = [
  { basketId: 'fotokopi_a4_500lu', re: /a4.*(?:80\s*gr|fotokopi).*(?<![\d.,])500/i },
  { basketId: 'defter_a4', re: /(?:defter|\bdf\.?\b).*\ba4\b|\ba4\b.*(?:defter|\bdf\.?\b)/i },
  { basketId: 'tukenmez_kalem', re: /t[üu]kenmez.*kalem/i, excludeRe: /stand|kutu|(?<![\d.,])50["'’]?l[ıi]/i },
];

export const SOK_ELEMENTARY_BASKETS = [
  { basketId: 'aycicek_yagi_1l', re: /ay[çc]i[çc]ek.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i },
  { basketId: 'cay_1kg', re: /[çc]ay.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i, excludeRe: /po[şs]et|demlik|bitki|ye[şs]il/i },
  { basketId: 'makarna_500g', re: /(?:makarna|spagetti|burgu|kelebek|fiyonk|boncuk).*(?<![\d.,])500\s*g\b/i, excludeRe: /sos|mac&cheese|haz[ıi]r|bulyon/i },
  { basketId: 'sut_1l', re: /s[üu]t.*(?<![\d.,])1\s*(?:l|lt|litre)\b/i, excludeRe: /badem|yulaf|soya|hindistan|kakaolu|muzlu|[çc]ilekli/i },
  { basketId: 'mercimek_1kg', re: /mercimek.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i },
  { basketId: 'bulgur_1kg', re: /bulgur.*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i },
  { basketId: 'pirinc_1kg', re: /pirin[çc].*(?<![\d.,])(?:1\s*kg|1000\s*g)\b/i },
  { basketId: 'yumurta_15', re: /yumurta.*(?<!\d)15(?!\d)/i, excludeRe: /eri[şs]te|makarna|çikolata|sürpriz/i },
  { basketId: 'yumurta_30', re: /yumurta.*(?<!\d)30(?!\d)/i, excludeRe: /eri[şs]te|makarna|çikolata|sürpriz/i },
  { basketId: 'beyaz_peynir_500g', re: /beyaz\s+peynir.*(?<![\d.,])500\s*g\b/i, excludeRe: /dilimli|lor/i },
  { basketId: 'yogurt_1500g', re: /yo[ğg]urt.*(?<![\d.,])(?:1500\s*g|1[.,]5\s*kg)\b/i, excludeRe: /s[üu]zme|tava/i },
  { basketId: 'sampuan', re: /[şs]ampuan.*(?<![\d.,])(?:350|400|450|500)\s*ml\b/i },
  { basketId: 'dis_macunu', re: /di[şs]\s+macunu.*(?<![\d.,])(?:75|100)\s*ml\b/i },
  { basketId: 'tuvalet_kagidi_16li', re: /tuvalet\s+ka[ğg][ıi]d[ıi].*(?<!\d)16(?!\d)/i },
  { basketId: 'camasir_deterjani_sivi', re: /s[ıi]v[ıi].*[çc]ama[şs][ıi]r\s+deterjan[ıi]|[çc]ama[şs][ıi]r\s+deterjan[ıi].*s[ıi]v[ıi]/i, excludeRe: /kaps[üu]l|toz/i },
];

async function collectOfisgross() {
  const allProducts = [];
  const seen = new Set();
  const checked = [];
  let blockedCount = 0;
  let okCount = 0;
  let lastError = null;

  for (const target of OFISGROSS_CATEGORY_TARGETS) {
    const res = await fetchResource(target.url);
    checked.push({
      category: target.key,
      url: res.finalUrl,
      http_status: res.status,
      blocked: res.blocked,
      attempts: res.attempts ?? null,
    });

    if (res.blocked) {
      blockedCount += 1;
      lastError = res.error;
      break;
    }
    if (!res.ok) {
      lastError = res.error;
      continue;
    }

    okCount += 1;
    const found = extractOfisgrossCategoryProducts(res.text, res.finalUrl, 40);
    checked[checked.length - 1].products_found = found.length;
    for (const item of found) {
      const key = `${item.name.toLowerCase()}|${item.price_try}`;
      if (!seen.has(key)) {
        seen.add(key);
        allProducts.push({ ...item, category: target.key });
      }
    }
  }

  const expectedTracked = OFISGROSS_TRACKED_SPECS.length;

  if (blockedCount > 0 && allProducts.length === 0) {
    return {
      status: 'blocked',
      data: {
        checked,
        reason: lastError || 'Blocked by bot/WAF protection',
        tracked_matched: 0,
        tracked_total: expectedTracked,
        missing_tracked_ids: OFISGROSS_TRACKED_SPECS.map((s) => s.itemId),
        tracked_items: {},
        elementary_baskets: {},
        sampled_products: [],
      },
    };
  }

  if (okCount === 0) {
    return {
      status: 'error',
      data: {
        checked,
        error: lastError || 'All category requests failed',
        tracked_matched: 0,
        tracked_total: expectedTracked,
        missing_tracked_ids: OFISGROSS_TRACKED_SPECS.map((s) => s.itemId),
        tracked_items: {},
        elementary_baskets: {},
        sampled_products: [],
      },
    };
  }

  const trackedItems = {};
  const missingTrackedIds = [];
  let trackedMatched = 0;
  for (const spec of OFISGROSS_TRACKED_SPECS) {
    const match = allProducts.find((p) => {
      const normName = normalizeTrLower(p.name);
      return spec.re.test(normName) && (!spec.excludeRe || !spec.excludeRe.test(normName));
    });
    if (match) {
      trackedMatched += 1;
      trackedItems[spec.itemId] = {
        name: match.name,
        category: match.category,
        price_try: match.price_try,
        currency: match.currency || 'TRY',
        url: match.url,
      };
    } else {
      missingTrackedIds.push(spec.itemId);
    }
  }
  const elementaryBaskets = buildElementaryBaskets(allProducts, OFISGROSS_ELEMENTARY_BASKETS);

  const sampledProducts = [
    ...Object.values(trackedItems),
    ...allProducts.filter((p) => !Object.values(trackedItems).some((t) => t.name === p.name)),
  ].slice(0, 12);

  let status = 'ok';
  if (allProducts.length === 0) {
    status = 'error';
  } else if (trackedMatched < expectedTracked) {
    status = 'partial';
  }

  return {
    status,
    data: {
      url: OFISGROSS_CATEGORY_TARGETS[0].url,
      checked,
      product_count: allProducts.length,
      tracked_matched: trackedMatched,
      tracked_total: expectedTracked,
      missing_tracked_ids: missingTrackedIds,
      tracked_items: trackedItems,
      elementary_baskets: elementaryBaskets,
      sampled_products: sampledProducts,
    },
  };
}

// ---------------------------------------------------------------------------
// Source 5: ŞOK Market (https://www.sokmarket.com.tr/)
// ---------------------------------------------------------------------------

const SOK_SEARCH_QUERIES = [
  'evin aycicek',
  'deren cay',
  'piyale makarna',
  'mis sut',
  'anadolu bulgur',
  'anadolu pirinc',
  'anadolu mercimek',
  'yumurta',
  'mis beyaz peynir',
  'mis yogurt',
  'tost ekmegi',
  'pilic bonfile',
  'domates',
  'patates',
  'su 5 l',
  'sampuan',
  'dis macunu',
  'tuvalet kagidi',
  'camasir deterjani',
];

/**
 * @param {string} html
 * @param {string} baseUrl
 * @param {Record<string, number> | null} [stats]
 * @returns {any[]}
 */
export function extractSokProductsFromFlight(html, baseUrl, stats = null) {
  const lines = extractNextFlightLines(html, stats);
  const products = [];
  const seen = new Set();

  if (stats) {
    stats.flight_lines = lines.length;
    stats.initial_search_lines = 0;
    stats.parse_errors = 0;
  }

  for (const line of lines) {
    if (!line.includes('initialSearchResult')) continue;
    if (stats) stats.initial_search_lines += 1;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    let parsed;
    try {
      parsed = JSON.parse(line.slice(colon + 1));
    } catch {
      if (stats) stats.parse_errors += 1;
      continue;
    }

    const holder = findInTree(parsed, (n) => Array.isArray(n.initialSearchResult?.results));
    if (!holder) continue;

    for (const r of holder.initialSearchResult.results) {
      const name = typeof r?.product?.name === 'string' ? r.product.name.replace(/\s+/g, ' ').trim() : null;
      const discounted = r?.prices?.discounted?.value;
      const original = r?.prices?.original?.value;
      const price = parseTurkishNumber(discounted ?? original);
      if (!name || price === null || price <= 0 || price > 20_000) continue;
      const key = `${name.toLowerCase()}|${price}`;
      if (seen.has(key)) continue;
      seen.add(key);

      let url = baseUrl;
      if (r?.product?.path) {
        try {
          url = new URL(`/${String(r.product.path).replace(/^\/+/, '')}`, 'https://www.sokmarket.com.tr').href;
        } catch {
          url = baseUrl;
        }
      }

      products.push({
        id: r?.product?.id ? String(r.product.id) : null,
        name,
        price_try: price,
        original_price_try: parseTurkishNumber(original) ?? price,
        in_stock: r?.hasStock !== false,
        currency: 'TRY',
        url,
      });
    }
  }

  return products;
}

async function collectSokMarket() {
  const allProducts = [];
  const seen = new Set();
  const checked = [];
  let blockedCount = 0;
  let okCount = 0;
  let lastError = null;

  let wafAborted = false;
  const queryResults = await mapWithConcurrency(SOK_SEARCH_QUERIES, 2, async (q) => {
    if (wafAborted) return null;
    const url = `https://www.sokmarket.com.tr/arama?q=${encodeURIComponent(q)}`;
    const res = await fetchResource(url);
    if (res.blocked) {
      wafAborted = true;
    }
    return { q, res };
  });

  for (const itemResult of queryResults) {
    if (!itemResult) continue;
    const { q, res } = itemResult;
    const stats = {};
    const entry = {
      query: q,
      url: res.finalUrl,
      http_status: res.status,
      blocked: res.blocked,
      attempts: res.attempts ?? null,
    };
    checked.push(entry);

    if (res.blocked) {
      blockedCount += 1;
      lastError = res.error;
      continue;
    }

    if (!res.ok) {
      lastError = res.error;
      continue;
    }

    okCount += 1;
    const found = extractSokProductsFromFlight(res.text, res.finalUrl, stats);
    entry.flight_lines = stats.flight_lines ?? 0;
    entry.initial_search_lines = stats.initial_search_lines ?? 0;
    entry.parse_errors = stats.parse_errors ?? 0;
    entry.products_found = found.length;
    if (found.length === 0) {
      console.warn(
        `[collect_prices] sok_market: ${q} aramasında ürün ayrıştırılamadı (flight_lines=${stats.flight_lines ?? 0}, initialSearchResult=${stats.initial_search_lines ?? 0}, parse_errors=${stats.parse_errors ?? 0}) — ${res.finalUrl}`
      );
    }
    for (const item of found) {
      const key = `${item.name.toLowerCase()}|${item.price_try}`;
      if (!seen.has(key)) {
        seen.add(key);
        allProducts.push(item);
      }
    }
  }

  const expectedTracked = SOK_TRACKED_SPECS.length;

  if (blockedCount > 0 && allProducts.length === 0) {
    return {
      status: 'blocked',
      data: {
        checked,
        reason: lastError || 'Blocked by bot/WAF protection',
        tracked_matched: 0,
        tracked_total: expectedTracked,
        expected_tracked_products: expectedTracked,
        missing_tracked_ids: SOK_TRACKED_SPECS.map((s) => s.itemId),
        tracked_items: {},
        elementary_baskets: {},
        sampled_products: [],
      },
    };
  }

  if (okCount === 0) {
    return {
      status: 'error',
      data: {
        checked,
        error: lastError || 'All requests failed',
        tracked_matched: 0,
        tracked_total: expectedTracked,
        expected_tracked_products: expectedTracked,
        missing_tracked_ids: SOK_TRACKED_SPECS.map((s) => s.itemId),
        tracked_items: {},
        elementary_baskets: {},
        sampled_products: [],
      },
    };
  }

  const trackedItems = {};
  const missingTrackedIds = [];
  let trackedMatched = 0;
  let fallbackMatchedCount = 0;
  let unitNormalizedCount = 0;
  for (const spec of SOK_TRACKED_SPECS) {
    const resolved = matchTrackedSpecProduct(allProducts, spec, normalizeTrLower);
    if (resolved) {
      const match = resolved.product;
      trackedMatched += 1;
      if (resolved.matched_via.startsWith('fallback')) fallbackMatchedCount += 1;
      if (resolved.normalized) unitNormalizedCount += 1;
      trackedItems[spec.itemId] = {
        id: match.id,
        name: match.name,
        price_try: resolved.price_try,
        ...(resolved.normalized
          ? {
              raw_price_try: resolved.raw_price_try,
              detected_qty: resolved.detected_qty,
              target_qty: resolved.target_qty,
              unit_kind: resolved.unit_kind,
            }
          : {}),
        ...(resolved.matched_via !== 'primary' ? { matched_via: resolved.matched_via } : {}),
        original_price_try: match.original_price_try,
        in_stock: match.in_stock,
        currency: 'TRY',
        url: match.url,
      };
    } else {
      missingTrackedIds.push(spec.itemId);
    }
  }
  const elementaryBaskets = buildElementaryBaskets(allProducts, SOK_ELEMENTARY_BASKETS);

  // F16: Beklenen izlenen ürün sayısı SOK_TRACKED_SPECS.length. Eksik/fazla eşleşme sessizce
  // `partial` sayılmaz; uyarı ve gerekirse `error` olarak raporlanır.
  const warnings = [];
  if (allProducts.length === 0) {
    warnings.push(
      `Hiç ürün ayrıştırılamadı (${okCount}/${SOK_SEARCH_QUERIES.length} arama HTTP olarak başarılı) — parser/HTML yapısı değişmiş olabilir.`
    );
  }
  if (trackedMatched === 0) {
    warnings.push(
      `İzlenen ${expectedTracked} SKU'nun hiçbiri eşleşmedi (0/${expectedTracked}); ${allProducts.length} ürün ayrıştırıldı.`
    );
  } else if (trackedMatched < expectedTracked) {
    warnings.push(
      `İzlenen SKU eşleşmesi eksik: ${trackedMatched}/${expectedTracked} (${allProducts.length} ürün ayrıştırıldı; eksik: ${missingTrackedIds.join(', ')}).`
    );
  }
  for (const warning of warnings) {
    console.warn(`[collect_prices] sok_market: ${warning}`);
  }

  let status = 'ok';
  if (allProducts.length === 0 || trackedMatched === 0) {
    status = 'error';
  } else if (trackedMatched < expectedTracked) {
    status = 'partial';
  }

  return {
    status,
    data: {
      checked,
      product_count: allProducts.length,
      total_parsed_products: allProducts.length,
      tracked_matched: trackedMatched,
      tracked_total: expectedTracked,
      expected_tracked_products: expectedTracked,
      fallback_matched: fallbackMatchedCount,
      unit_normalized: unitNormalizedCount,
      missing_tracked_ids: missingTrackedIds,
      warnings,
      tracked_items: trackedItems,
      elementary_baskets: elementaryBaskets,
      sampled_products: Object.values(trackedItems).length > 0
        ? Object.values(trackedItems)
        : allProducts.slice(0, 10),
    },
  };
}


// ---------------------------------------------------------------------------
// Source 6: TÜBİTAK Market Fiyatı — Beytepe Çoklu Market Medyanı
// (https://api.marketfiyati.org.tr — ŞOK, Migros, A101, BİM, Carrefour, Tarım Kredi)
// ---------------------------------------------------------------------------

const MARKETFIYATI_API_BASE = 'https://api.marketfiyati.org.tr/api/v2';
const BEYTEPE_COORDS = { latitude: 39.8669, longitude: 32.7336, distance: 6 };
const MARKETFIYATI_MAX_DEPOTS_PER_CHAIN = 2;

export function extractMarketFiyatiSpecMedian(contentRows, spec) {
  if (!Array.isArray(contentRows) || contentRows.length === 0) return null;
  const perChainPrices = new Map();
  let totalOffers = 0;

  for (const product of contentRows) {
    const title = String(product?.title || '').replace(/\s+/g, ' ').trim();
    if (!title) continue;
    const normTitle = normalizeTrLower(title);
    if (!spec.titleRe.test(normTitle)) continue;
    if (spec.excludeRe && spec.excludeRe.test(normTitle)) continue;

    for (const offer of Array.isArray(product?.productDepotInfoList) ? product.productDepotInfoList : []) {
      const unitStr = String(offer?.unitPrice || '');
      const unitVal = typeof offer?.unitPriceValue === 'number'
        ? offer.unitPriceValue
        : parseTurkishNumber(unitStr);
      if (typeof unitVal !== 'number' || !Number.isFinite(unitVal)) continue;
      if (unitVal < spec.minPrice || unitVal > spec.maxPrice) continue;
      if (spec.expectedUnitRe && unitStr && !spec.expectedUnitRe.test(unitStr)) continue;

      const chain = String(offer?.marketAdi || 'diger').toLowerCase();
      if (!perChainPrices.has(chain)) perChainPrices.set(chain, []);
      perChainPrices.get(chain).push(unitVal);
      totalOffers += 1;
    }
  }

  if (perChainPrices.size === 0) return null;

  // Compute per-chain median first so one chain with many SKUs cannot dominate the cross-chain median
  const chainMedians = {};
  const chainValues = [];
  for (const [chain, vals] of [...perChainPrices.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const med = computeMedian(vals);
    if (med !== null) {
      chainMedians[chain] = med;
      chainValues.push(med);
    }
  }

  if (chainValues.length === 0) return null;
  const sorted = [...chainValues].sort((a, b) => a - b);
  return {
    median_try: computeMedian(sorted),
    min_try: sorted[0],
    max_try: sorted[sorted.length - 1],
    chain_count: sorted.length,
    offer_count: totalOffers,
    unit: spec.unit,
    chains: chainMedians,
  };
}

async function collectMarketFiyatiBeytepe() {
  const jsonHeaders = {
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };

  const nearRes = await fetchResource(`${MARKETFIYATI_API_BASE}/nearest`, {
    method: 'POST',
    headers: jsonHeaders,
    body: JSON.stringify(BEYTEPE_COORDS),
  });

  if (nearRes.blocked) {
    return {
      status: 'blocked',
      data: { url: `${MARKETFIYATI_API_BASE}/nearest`, http_status: nearRes.status, reason: nearRes.error },
    };
  }
  if (!nearRes.ok) {
    return {
      status: 'error',
      data: { url: `${MARKETFIYATI_API_BASE}/nearest`, http_status: nearRes.status, error: nearRes.error },
    };
  }

  let nearestDepots = [];
  try {
    const parsed = JSON.parse(nearRes.text);
    if (Array.isArray(parsed)) nearestDepots = parsed;
  } catch (err) {
    return {
      status: 'error',
      data: { error: `nearest JSON ayrıştırılamadı: ${err?.message || String(err)}` },
    };
  }

  const depotsByChain = new Map();
  const selectedDepots = [];
  for (const d of nearestDepots) {
    if (!d?.id || !d?.marketName) continue;
    const chain = String(d.marketName).toLowerCase();
    const list = depotsByChain.get(chain) || [];
    if (list.length >= MARKETFIYATI_MAX_DEPOTS_PER_CHAIN) continue;
    list.push({ id: String(d.id), seller: d.sellerName || d.id });
    depotsByChain.set(chain, list);
    selectedDepots.push(String(d.id));
  }

  if (selectedDepots.length === 0) {
    return {
      status: 'partial',
      data: { note: 'Beytepe 6 km yarıçapında marketfiyati deposu bulunamadı' },
    };
  }

  const queryResults = await mapWithConcurrency(MARKETFIYATI_BASKET_SPECS, 2, async (spec) => {
    const res = await fetchResource(`${MARKETFIYATI_API_BASE}/search`, {
      method: 'POST',
      headers: jsonHeaders,
      body: JSON.stringify({
        keywords: spec.query,
        pages: 0,
        size: 20,
        depots: selectedDepots,
      }),
    });
    if (!res.ok) return { spec, ok: false, status: res.status, error: res.error, result: null };
    try {
      const payload = JSON.parse(res.text);
      const summary = extractMarketFiyatiSpecMedian(payload?.content, spec);
      return { spec, ok: true, status: res.status, error: null, result: summary };
    } catch (err) {
      return { spec, ok: false, status: res.status, error: err?.message || String(err), result: null };
    }
  });

  const trackedItems = {};
  const missingTrackedIds = [];
  let trackedMatched = 0;

  for (const qr of queryResults) {
    if (qr.result && typeof qr.result.median_try === 'number') {
      trackedMatched += 1;
      trackedItems[qr.spec.itemId] = {
        price_try: qr.result.median_try,
        min_try: qr.result.min_try,
        max_try: qr.result.max_try,
        unit: qr.result.unit,
        chain_count: qr.result.chain_count,
        offer_count: qr.result.offer_count,
        chains: qr.result.chains,
      };
    } else {
      missingTrackedIds.push(qr.spec.itemId);
    }
  }

  const expectedTotal = MARKETFIYATI_BASKET_SPECS.length;
  let status = 'ok';
  if (trackedMatched === 0) status = 'error';
  else if (trackedMatched < expectedTotal) status = 'partial';

  return {
    status,
    data: {
      location: 'Beytepe (39.8669, 32.7336 · 6 km)',
      depot_count: selectedDepots.length,
      chains_available: [...depotsByChain.keys()].sort(),
      tracked_matched: trackedMatched,
      tracked_total: expectedTotal,
      missing_tracked_ids: missingTrackedIds,
      tracked_items: trackedItems,
    },
  };
}

// ---------------------------------------------------------------------------
// Source 7 (Weekly): Digital Student Subscriptions & Utility Tariff Watch
// (Spotify Öğrenci, YouTube Premium Öğrenci, EPDK elektrik tarife takibi)
// ---------------------------------------------------------------------------

export function extractSpotifyStudentPrice(html) {
  if (typeof html !== 'string' || !html) return null;
  const text = stripHtml(html);
  const patterns = [
    /(?:ayl[ıi]k\s+sadece|sonras[ıi]nda\s+ayl[ıi]k|ayda(?:\s+sadece)?)\s*(?:₺|TL)?\s*(\d{2,4}(?:[.,]\d{1,2})?)\s*(?:TL|₺)?/i,
    /₺\s*(\d{2,4}(?:[.,]\d{1,2})?)\s*(?:\/\s*ay|\s*ayl[ıi]k|\.\s*[İI]stedi[ğg]in)/i,
    /(\d{2,4}(?:[.,]\d{1,2})?)\s*(?:TL|₺)\s*\/\s*ay/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m) {
      const val = parseTurkishNumber(m[1]);
      if (val !== null && val >= 15 && val <= 1_000) return round2(val);
    }
  }
  return null;
}

export function extractYoutubeStudentPrice(html) {
  if (typeof html !== 'string' || !html) return null;
  // Prefer explicit student-plan context before falling back to the lowest monthly tier
  const studentBlockMatch = html.match(
    /(?:Öğrenci|Student)[\s\S]{0,600}?(?:₺|TRY)\s*(\d{2,4}(?:[.,]\d{1,2})?)[^"<\n]{0,12}\/\s*ay/i
  );
  if (studentBlockMatch) {
    const val = parseTurkishNumber(studentBlockMatch[1]);
    if (val !== null && val >= 20 && val <= 1_000) return round2(val);
  }
  const allMonthly = [...html.matchAll(/₺\s*(\d{2,4}(?:[.,]\d{1,2})?)[^"<\n]{0,8}\/\s*ay/gi)]
    .map((m) => parseTurkishNumber(m[1]))
    .filter((v) => v !== null && v >= 20 && v <= 1_000);
  if (allMonthly.length > 0) {
    // On YouTube Premium TR page, Student is always the lowest recurring monthly tier
    return round2(Math.min(...allMonthly));
  }
  return null;
}

async function collectDigitalSubscriptionsAndUtilities() {
  const urls = {
    spotify_student: 'https://www.spotify.com/tr-tr/student/',
    youtube_premium: 'https://www.youtube.com/premium',
    epdk_tarife: 'https://www.epdk.gov.tr/Detay/Icerik/3-1327/elektrik-faturalarina-esas-tarife-tablolari',
  };

  const [spRes, ytRes, epdkRes] = await Promise.all([
    fetchResource(urls.spotify_student),
    fetchResource(urls.youtube_premium),
    fetchResource(urls.epdk_tarife),
  ]);

  const trackedItems = {};
  const missingTrackedIds = [];

  const spPrice = spRes.ok ? extractSpotifyStudentPrice(spRes.text) : null;
  if (spPrice !== null) {
    trackedItems.spotify_premium_ogrenci = {
      name: 'Spotify Premium Öğrenci',
      price_try: spPrice,
      unit: 'TRY/ay',
      url: spRes.finalUrl,
    };
  } else {
    missingTrackedIds.push('spotify_premium_ogrenci');
  }

  const ytPrice = ytRes.ok ? extractYoutubeStudentPrice(ytRes.text) : null;
  if (ytPrice !== null) {
    trackedItems.youtube_premium_ogrenci = {
      name: 'YouTube Premium Öğrenci',
      price_try: ytPrice,
      unit: 'TRY/ay',
      url: ytRes.finalUrl,
    };
  } else {
    missingTrackedIds.push('youtube_premium_ogrenci');
  }

  const epdkLinks = epdkRes.ok
    ? [...new Set([...epdkRes.text.matchAll(/href=["']([^"']*(?:Download|Tarife|Indir|xlsx?|pdf)[^"']*)["']/gi)].map((m) => {
        try {
          return new URL(decodeHtmlEntities(m[1]), epdkRes.finalUrl).href;
        } catch {
          return null;
        }
      }).filter(Boolean))].slice(0, 12)
    : [];

  const matchedCount = Object.keys(trackedItems).length;
  let status = 'ok';
  if (matchedCount === 0 && !epdkRes.ok) {
    status = spRes.blocked && ytRes.blocked ? 'blocked' : 'error';
  } else if (matchedCount < 2) {
    status = 'partial';
  }

  return {
    status,
    data: {
      cadence: 'weekly',
      http_status: {
        spotify_student: spRes.status,
        youtube_premium: ytRes.status,
        epdk_tarife: epdkRes.status,
      },
      tracked_matched: matchedCount,
      tracked_total: 2,
      missing_tracked_ids: missingTrackedIds,
      tracked_items: trackedItems,
      epdk_tariff_watch: {
        url: epdkRes.finalUrl,
        link_count: epdkLinks.length,
        links: epdkLinks,
      },
    },
  };
}

// ---------------------------------------------------------------------------
// Safe runner & snapshot persistence
// ---------------------------------------------------------------------------

async function runSourceSafely(name, fn) {
  const startedAt = Date.now();
  try {
    const result = await fn();
    return {
      status: result?.status || 'error',
      duration_ms: Date.now() - startedAt,
      data: result?.data ?? {},
    };
  } catch (err) {
    return {
      status: 'error',
      duration_ms: Date.now() - startedAt,
      data: { error: `Unhandled collector exception: ${err?.message || String(err)}` },
    };
  }
}

export function parseCliArgs(argv) {
  let dryRun = false;
  let outputPath = DEFAULT_OUTPUT_PATH;
  let healthReportPath = null;
  let allowUnhealthy = false;
  let includeWeekly = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--dry-run') {
      dryRun = true;
    } else if (arg === '--out' && argv[i + 1]) {
      outputPath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    } else if (arg === '--health-report-json' && argv[i + 1]) {
      healthReportPath = resolve(process.cwd(), argv[i + 1]);
      i += 1;
    } else if (arg === '--allow-unhealthy') {
      allowUnhealthy = true;
    } else if (arg === '--weekly') {
      includeWeekly = true;
    }
  }

  return { dryRun, outputPath, healthReportPath, allowUnhealthy, includeWeekly };
}

function createInitialStore() {
  return {
    schema_version: 1,
    project: 'hacettepe-price-index',
    description: 'Automated scheduled web price & tariff snapshots collected via GitHub Actions.',
    max_runs: MAX_RUNS,
    last_updated_utc: null,
    runs: [],
  };
}

export async function loadSnapshotStore(filePath) {
  let raw;
  try {
    raw = await readFile(filePath, 'utf8');
  } catch (err) {
    // F14: Sadece dosya yoksa yeni depo oluştur. Okuma hatası geçmişi silmemeli.
    if (err?.code === 'ENOENT') return createInitialStore();
    throw new Error(`Snapshot deposu okunamadı (${filePath}): ${err?.message || String(err)}`);
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new Error(
      `Snapshot deposu bozuk JSON (${filePath}): ${err?.message || String(err)}. ` +
        'Geçmişi sıfırlamak yerine işlem durduruldu; dosyayı yedekten onarın.'
    );
  }

  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.runs)) {
    throw new Error(
      `Snapshot deposu şeması geçersiz (${filePath}): 'runs' dizisi bulunamadı. ` +
        'Geçmişi sıfırlamak yerine işlem durduruldu.'
    );
  }

  return {
    ...createInitialStore(),
    ...parsed,
    max_runs: Number.isInteger(parsed.max_runs) && parsed.max_runs > 0 ? parsed.max_runs : MAX_RUNS,
    runs: parsed.runs,
  };
}

export const CRITICAL_COLLECTOR_SOURCES = ['webtufe', 'sok_market'];

function summarizeSources(sources) {
  const summary = { ok: 0, partial: 0, blocked: 0, error: 0 };
  for (const res of Object.values(sources || {})) {
    const status = res?.status;
    if (Object.prototype.hasOwnProperty.call(summary, status)) {
      summary[status] += 1;
    } else {
      summary.error += 1;
    }
  }
  return summary;
}

/**
 * Evaluates collector run health so total or critical-source outages cannot
 * silently pass CI or mask dataset staleness in automated_snapshots.json.
 *
 * @param {Record<string, { status?: string }>} sources
 * @param {{ date?: string | null, timestampUtc?: string | null, criticalSources?: string[] }} [options]
 */
export function evaluateCollectionHealth(
  sources,
  { date = null, timestampUtc = null, criticalSources = CRITICAL_COLLECTOR_SOURCES } = {}
) {
  const entries = Object.entries(sources || {});
  const summary = summarizeSources(sources);
  const okSources = [];
  const partialSources = [];
  const failedSources = [];

  for (const [key, res] of entries) {
    const st = res?.status;
    if (st === 'ok') okSources.push(key);
    else if (st === 'partial') partialSources.push(key);
    else failedSources.push(key);
  }

  const totalFailure = entries.length > 0 && summary.ok === 0 && summary.partial === 0;
  const noOkSources = entries.length > 0 && summary.ok === 0;
  const presentCritical = criticalSources.filter((k) =>
    Object.prototype.hasOwnProperty.call(sources || {}, k)
  );
  const criticalBothFailed =
    presentCritical.length >= 2 &&
    presentCritical.every((k) => {
      const st = sources[k]?.status;
      return st !== 'ok' && st !== 'partial';
    });

  const fatalReasons = [];
  if (totalFailure) {
    fatalReasons.push(
      `Tüm kaynaklar başarısız veya engelli (ok=0, partial=0, blocked=${summary.blocked}, error=${summary.error})`
    );
  } else if (noOkSources) {
    fatalReasons.push(
      `Hiçbir kaynak 'ok' dönmedi (ok=0, partial=${summary.partial}, blocked=${summary.blocked}, error=${summary.error})`
    );
  }
  if (criticalBothFailed) {
    fatalReasons.push(
      `Kritik kaynaklar birlikte başarısız (${presentCritical.join(' + ')})`
    );
  }

  return {
    date,
    timestamp_utc: timestampUtc,
    healthy: fatalReasons.length === 0,
    total_failure: totalFailure,
    should_persist_snapshot: !totalFailure,
    critical_both_failed: criticalBothFailed,
    summary,
    ok_sources: okSources,
    partial_sources: partialSources,
    failed_sources: failedSources,
    fatal_reasons: fatalReasons,
  };
}

/**
 * F13: Aynı gün ikinci koşu öncekini ezmez. Yalnızca yeni `ok` kaynaklar
 * yazılır; mevcut bir `ok` kaynak başarısız/partial bir koşuyla ezilmez.
 * Daha önce hiç görülmemiş kaynaklar her durumda eklenir.
 */
const SOURCE_STATUS_RANK = {
  ok: 4,
  partial: 3,
  blocked: 2,
  error: 1,
};

function sourceCompletenessScore(source) {
  const data = source?.data;
  if (!data || typeof data !== 'object') return 0;
  if (typeof data.tracked_matched === 'number') return data.tracked_matched * 1000 + (data.product_count ?? 0);
  if (typeof data.product_count === 'number') return data.product_count;
  if (typeof data.guides_reachable === 'number') return data.guides_reachable;
  if (data.tracked_items && typeof data.tracked_items === 'object') {
    return Object.keys(data.tracked_items).length * 1000;
  }
  return 0;
}

export function mergeRunSources(previousRun, nextRun) {
  const merged = { ...(previousRun?.sources || {}) };
  for (const [key, nextSource] of Object.entries(nextRun.sources || {})) {
    const prevSource = merged[key];
    if (!prevSource) {
      merged[key] = nextSource;
      continue;
    }

    const prevRank = SOURCE_STATUS_RANK[prevSource.status] ?? 0;
    const nextRank = SOURCE_STATUS_RANK[nextSource?.status] ?? 0;

    // Never degrade status on same-day re-runs (ok > partial > blocked > error)
    if (prevRank > nextRank) {
      continue;
    }

    // When both are partial, preserve union of tracked_items and keep the richer source
    if (prevRank === nextRank && prevSource.status === 'partial') {
      const prevTracked = prevSource.data?.tracked_items;
      const nextTracked = nextSource?.data?.tracked_items;
      if (
        prevTracked &&
        nextTracked &&
        typeof prevTracked === 'object' &&
        typeof nextTracked === 'object'
      ) {
        const combinedTracked = { ...prevTracked, ...nextTracked };
        const matchedCount = Object.keys(combinedTracked).length;
        const base =
          sourceCompletenessScore(nextSource) >= sourceCompletenessScore(prevSource)
            ? nextSource
            : prevSource;
        const totalExpected = base.data?.tracked_total ?? base.data?.expected_tracked_products ?? 0;
        const missingIds = Array.isArray(base.data?.missing_tracked_ids)
          ? base.data.missing_tracked_ids.filter((id) => !Object.prototype.hasOwnProperty.call(combinedTracked, id))
          : [];
        merged[key] = {
          ...base,
          status: totalExpected > 0 && matchedCount >= totalExpected ? 'ok' : 'partial',
          data: {
            ...base.data,
            tracked_items: combinedTracked,
            tracked_matched: matchedCount,
            missing_tracked_ids: missingIds,
          },
        };
        continue;
      }

      if (sourceCompletenessScore(prevSource) > sourceCompletenessScore(nextSource)) {
        continue;
      }
    }

    merged[key] = nextSource;
  }
  return merged;
}

/**
 * Aynı tarihli run'ı kaynak bazında birleştirir; 365 sınırını aşan eski
 * run'ları silmek yerine arşive taşınmak üzere döndürür.
 */
export function upsertRun(store, runEntry) {
  const existing = store.runs.find((r) => r && r.date === runEntry.date);
  let mergedRun = runEntry;

  if (existing) {
    const sources = mergeRunSources(existing, runEntry);
    mergedRun = {
      ...existing,
      ...runEntry,
      summary: summarizeSources(sources),
      sources,
    };
  }

  const filtered = store.runs.filter((r) => r && r.date !== runEntry.date);
  filtered.push(mergedRun);
  filtered.sort((a, b) => String(a.date).localeCompare(String(b.date)));

  const limit = store.max_runs || MAX_RUNS;
  const overflowCount = Math.max(0, filtered.length - limit);
  const archived = overflowCount > 0 ? filtered.slice(0, overflowCount) : [];
  const trimmed = overflowCount > 0 ? filtered.slice(overflowCount) : filtered;

  return {
    store: {
      ...store,
      last_updated_utc: runEntry.timestamp_utc,
      runs: trimmed,
    },
    archived,
  };
}

export async function archiveRuns(outputPath, runs) {
  const byMonth = new Map();
  for (const run of runs) {
    const ym = String(run?.date || '').slice(0, 7);
    if (!/^\d{4}-\d{2}$/.test(ym)) {
      throw new Error(`Arşivlenecek run için geçersiz tarih: ${JSON.stringify(run?.date)}`);
    }
    if (!byMonth.has(ym)) byMonth.set(ym, []);
    byMonth.get(ym).push(run);
  }

  for (const [ym, monthRuns] of byMonth) {
    const filePath = resolve(dirname(outputPath), 'snapshot_archive', `${ym}.json`);
    let archive;
    try {
      const raw = await readFile(filePath, 'utf8');
      archive = JSON.parse(raw);
      if (!archive || typeof archive !== 'object' || !Array.isArray(archive.runs)) {
        throw new Error("'runs' dizisi bulunamadı");
      }
    } catch (err) {
      if (err?.code === 'ENOENT') {
        archive = {
          schema_version: 1,
          project: 'hacettepe-price-index',
          description: 'Rolling snapshot limitini aşan aylık arşivlenmiş run kayıtları.',
          period: ym,
          last_updated_utc: null,
          runs: [],
        };
      } else {
        // Arşiv bozuksa üzerine yazıp geçmişi kaybetme.
        throw new Error(`Snapshot arşivi okunamadı (${filePath}): ${err?.message || String(err)}`);
      }
    }

    const byDate = new Map(archive.runs.filter((r) => r?.date).map((r) => [r.date, r]));
    for (const run of monthRuns) byDate.set(run.date, run);
    archive.runs = [...byDate.values()].sort((a, b) => String(a.date).localeCompare(String(b.date)));
    archive.last_updated_utc = new Date().toISOString();
    writeJsonAtomic(filePath, archive, { backup: true });
    console.log(
      `[collect_prices] ${monthRuns.length} eski run arşive taşındı: ${filePath} (toplam ${archive.runs.length})`
    );
  }
}

// Hangi kaynakların prices/webtufe dosyalarına yansıdığını açıkça belirtir (F18).
// `collector_only`: veri izleme/teşhis amaçlı toplanır, otomatik fiyat eşlemesi yoktur.
const SOURCE_SYNC_STATUS = {
  webtufe: 'synced',
  cati_acik_bufe: 'synced',
  atatepe_cafe: 'synced',
  hacettepe_sksdb: 'partial_sync_atletik_tariff',
  osym_fees: 'audit_only',
  ofisgross: 'synced',
  sok_market: 'synced',
  marketfiyati_beytepe: 'synced',
  digital_subscriptions: 'synced_weekly',
};

export function shouldRunWeeklyCollectors(existingStore, now = new Date(), forceWeekly = false) {
  if (forceWeekly) return true;
  // Always run on Mondays (UTC day 1)
  if (now.getUTCDay() === 1) return true;
  const runs = Array.isArray(existingStore?.runs) ? existingStore.runs : [];
  const lastWeeklyRun = [...runs]
    .reverse()
    .find((r) => r?.sources?.digital_subscriptions?.status === 'ok' || r?.sources?.digital_subscriptions?.status === 'partial');
  if (!lastWeeklyRun?.date) return true;
  const ageDays = Math.floor(
    (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
      Date.parse(`${lastWeeklyRun.date}T00:00:00Z`)) /
      86_400_000
  );
  return ageDays >= 7;
}

async function main() {
  const { dryRun, outputPath, healthReportPath, allowUnhealthy, includeWeekly } = parseCliArgs(
    process.argv.slice(2)
  );
  const now = new Date();
  const timestampUtc = now.toISOString();
  const dateStr = timestampUtc.slice(0, 10);

  let existingStoreForCadence = null;
  try {
    existingStoreForCadence = await loadSnapshotStore(outputPath);
  } catch {
    // Will be handled cleanly during persistence if needed
  }
  const runWeekly = shouldRunWeeklyCollectors(existingStoreForCadence, now, includeWeekly);

  console.log(`[collect_prices] Starting snapshot run for ${dateStr} (${timestampUtc})${dryRun ? ' [DRY RUN]' : ''}${runWeekly ? ' [+WEEKLY]' : ''}`);

  const collectors = [
    ['webtufe', collectWebTufe],
    ['cati_acik_bufe', collectCatiAcikBufe],
    ['atatepe_cafe', collectAtatepeCafe],
    ['hacettepe_sksdb', collectHacettepeSksdb],
    ['osym_fees', collectOsymFees],
    ['ofisgross', collectOfisgross],
    ['sok_market', collectSokMarket],
    ['marketfiyati_beytepe', collectMarketFiyatiBeytepe],
    ...(runWeekly ? [['digital_subscriptions', collectDigitalSubscriptionsAndUtilities]] : []),
  ];

  const entries = await Promise.all(
    collectors.map(async ([key, fn]) => [key, await runSourceSafely(key, fn)])
  );

  const sources = Object.fromEntries(entries);
  const health = evaluateCollectionHealth(sources, { date: dateStr, timestampUtc });
  const { summary } = health;

  for (const [key, res] of entries) {
    console.log(
      `  - ${key.padEnd(16)} status=${res.status.padEnd(7)} duration=${res.duration_ms}ms sync_status=${SOURCE_SYNC_STATUS[key] || 'unknown'}`
    );
  }

  if (healthReportPath) {
    writeJsonAtomic(healthReportPath, health, { backup: false });
  }

  const runEntry = {
    date: dateStr,
    timestamp_utc: timestampUtc,
    summary,
    sync_status: SOURCE_SYNC_STATUS,
    sources,
  };

  if (dryRun) {
    // Validate JSON serialization without touching disk
    const serialized = JSON.stringify(runEntry, null, 2);
    JSON.parse(serialized);
    console.log(
      `[collect_prices] Dry run complete (summary: ok=${summary.ok}, partial=${summary.partial}, blocked=${summary.blocked}, error=${summary.error}, healthy=${health.healthy}). No files modified.`
    );
  } else if (!health.should_persist_snapshot) {
    console.error(
      '[collect_prices] FATAL: Tüm kaynaklar başarısız/engelli; tazelik kontrolünü maskelememek için snapshot dosyası güncellenmedi.'
    );
  } else {
    const store = await loadSnapshotStore(outputPath);
    const { store: updated, archived } = upsertRun(store, runEntry);

    // Önce arşiv yazılır; arşiv yazımı başarısız olursa snapshot dosyasına
    // dokunulmaz, böylece 365 sınırını aşan run'lar kaybolmaz.
    if (archived.length > 0) {
      await archiveRuns(outputPath, archived);
    }
    writeJsonAtomic(outputPath, updated, { backup: true });

    console.log(
      `[collect_prices] Saved snapshot to ${outputPath} (total runs: ${updated.runs.length}, archived: ${archived.length}, ok=${summary.ok}, partial=${summary.partial}, blocked=${summary.blocked}, error=${summary.error}).`
    );
  }

  if (!health.healthy && !allowUnhealthy) {
    console.error(
      `[collect_prices] FATAL health gate: ${health.fatal_reasons.join('; ')}`
    );
    process.exitCode = 1;
  }
}

const isCliEntry =
  process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;

if (isCliEntry) {
  main().catch((err) => {
    console.error('[collect_prices] Unexpected fatal error:', err);
    process.exitCode = 1;
  });
}
