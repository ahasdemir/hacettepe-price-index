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
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { round2 as round2Strict, writeJsonAtomic, writeTextAtomic } from './lib/io_utils.mjs';
import {
  LIVE_EXAM_TARIFF_SPECS,
  OFISGROSS_TRACKED_SPECS,
  OSYM_FEE_REGISTRY,
  SOK_TRACKED_SPECS,
  USD_INDEXED_EXAM_SPECS,
} from './lib/tracked_specs.mjs';

export {
  LIVE_EXAM_TARIFF_SPECS,
  OFISGROSS_TRACKED_SPECS,
  OSYM_FEE_REGISTRY,
  SOK_TRACKED_SPECS,
  USD_INDEXED_EXAM_SPECS,
  writeJsonAtomic,
  writeTextAtomic,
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
  if (process.env.COLLECT_RETRY_NO_DELAY === '1') return 0;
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
export async function fetchWithRetry(url, { method = 'GET', headers = {}, maxAttempts = FETCH_MAX_ATTEMPTS, fetchImpl = fetch } = {}) {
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

export function isBotBlocked(status, headers, body = '') {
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

async function fetchResource(url, { method = 'GET', headers = {} } = {}) {
  const { response, text = '', blocked = false, attempts, lastError } = await fetchWithRetry(url, {
    method,
    headers,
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
  return typeof v === 'number' && Number.isFinite(v) ? round2Strict(v) : null;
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

export async function collectWebTufe() {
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

export async function collectCatiAcikBufe() {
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

export async function collectAtatepeCafe() {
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

export async function collectHacettepeSksdb() {
  const targets = {
    barinma_ucretleri:
      'https://sksdb.hacettepe.edu.tr/bidbnew/post.php?id=15&title=barinma-birimleri-ucretleri',
    atletik: 'https://atletik.hacettepe.edu.tr/',
    atletik_ucretleri: 'https://atletik.hacettepe.edu.tr/uyelik-tipi/uyelik-ucretleri',
  };

  const [barinmaRes, atletikRes, atletikUcretRes] = await Promise.all([
    fetchResource(targets.barinma_ucretleri),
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

  const pages = {
    barinma_ucretleri: summarizePage(barinmaRes),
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

export async function collectOsymFees() {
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

export async function collectOfisgross() {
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
        product_count: 0,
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

// Maximum unmatched SKUs eligible for direct PDP fallback in a single run.
// Keeps fallback polite and avoids masking broad search-parser failures.
export const SOK_MAX_PDP_FALLBACKS = 8;

// Rotating single/pair temporary store stockouts (verified `hasStock: false` on live PDP/search)
// within a 24-SKU live grocery basket are normal retail behavior and should not trigger
// false consecutive_degraded alerts as long as all queries succeed and 0 SKUs are unexplained.
export const SOK_MAX_VERIFIED_OOS_FOR_OK = 2;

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

function resolveFlightRefValue(value, flightById, parsedCache, seen = new Set()) {
  if (typeof value === 'string' && /^\$[0-9a-f]+$/i.test(value)) {
    const refId = value.slice(1);
    if (seen.has(refId) || !flightById.has(refId)) return value;
    seen.add(refId);
    if (!parsedCache.has(refId)) {
      try {
        parsedCache.set(refId, JSON.parse(flightById.get(refId)));
      } catch {
        parsedCache.set(refId, null);
      }
    }
    return resolveFlightRefValue(parsedCache.get(refId), flightById, parsedCache, seen);
  }
  return value;
}

function normalizeSokProductId(raw) {
  if (raw === null || raw === undefined) return null;
  const str = String(raw).trim();
  if (!str) return null;
  const dotIdx = str.indexOf('.');
  return dotIdx > 0 ? str.slice(0, dotIdx) : str;
}

/**
 * Extracts a single product record from a ŞOK Market Product Detail Page (PDP)
 * Next.js RSC Flight payload (`initialVariant` / `productData`), resolving
 * `$<hexId>` flight references when emitted out-of-line.
 *
 * Returns `{ id, name, price_try, original_price_try, in_stock, currency, url }`
 * or `null` if no valid PDP payload could be parsed.
 *
 * @param {string} html
 * @param {string} baseUrl
 * @param {Record<string, number> | null} [stats]
 * @returns {Record<string, any> | null}
 */
export function extractSokProductFromPdpFlight(html, baseUrl, stats = null) {
  const lines = extractNextFlightLines(html, stats);
  if (stats) {
    stats.flight_lines = lines.length;
    stats.pdp_lines = 0;
    stats.parse_errors = 0;
  }

  const flightById = new Map();
  for (const line of lines) {
    const match = line.match(/^([0-9a-f]+):([\s\S]+)$/i);
    if (match) {
      flightById.set(match[1], match[2]);
    }
  }
  const parsedCache = new Map();

  for (const line of lines) {
    if (!line.includes('initialVariant') && !line.includes('productData')) continue;
    if (stats) stats.pdp_lines += 1;
    const colon = line.indexOf(':');
    if (colon < 0) continue;

    let parsed;
    try {
      parsed = JSON.parse(line.slice(colon + 1));
    } catch {
      if (stats) stats.parse_errors += 1;
      continue;
    }

    const holder = findInTree(
      parsed,
      (n) => Boolean(n && typeof n === 'object' && (n.initialVariant || n.productData))
    );
    if (!holder) continue;

    const initialVariant = resolveFlightRefValue(holder.initialVariant, flightById, parsedCache);
    const productData = resolveFlightRefValue(holder.productData, flightById, parsedCache);
    const productObj = resolveFlightRefValue(productData?.product, flightById, parsedCache);

    const rawPrices =
      resolveFlightRefValue(initialVariant?.prices, flightById, parsedCache) ??
      resolveFlightRefValue(productData?.prices, flightById, parsedCache);
    const discountedObj = resolveFlightRefValue(rawPrices?.discounted, flightById, parsedCache);
    const originalObj = resolveFlightRefValue(rawPrices?.original, flightById, parsedCache);

    const discountedVal = parseTurkishNumber(discountedObj?.value ?? discountedObj);
    const originalVal = parseTurkishNumber(originalObj?.value ?? originalObj);
    const price = discountedVal ?? originalVal;
    const validPrice = price !== null && price > 0 && price <= 20_000 ? price : null;

    const id =
      normalizeSokProductId(productObj?.id) ??
      normalizeSokProductId(initialVariant?.id) ??
      normalizeSokProductId(productData?.id);
    const rawName =
      typeof productObj?.name === 'string' ? productObj.name.replace(/\s+/g, ' ').trim() : null;

    let inStock = true;
    if (typeof initialVariant?.hasStock === 'boolean') {
      inStock = initialVariant.hasStock;
    } else if (typeof productData?.hasStock === 'boolean') {
      inStock = productData.hasStock;
    }

    if (!rawName && !id) continue;
    // In-stock records must have a valid positive price; verified out-of-stock PDPs are still
    // returned even if ŞOK omits prices while out of stock.
    if (inStock && validPrice === null) continue;

    let url = baseUrl;
    if (typeof productObj?.path === 'string' && productObj.path.trim()) {
      try {
        url = new URL(
          `/${productObj.path.trim().replace(/^\/+/, '')}`,
          'https://www.sokmarket.com.tr'
        ).href;
      } catch {
        url = baseUrl;
      }
    }

    return {
      id,
      name: rawName,
      price_try: validPrice,
      original_price_try: originalVal && originalVal > 0 && originalVal <= 20_000 ? originalVal : validPrice,
      in_stock: inStock,
      currency: 'TRY',
      url,
    };
  }

  return null;
}

/**
 * Matches a single `SOK_TRACKED_SPECS` entry against parsed products.
 * Prefers exact canonical `spec.productId` (resilient to product renames like
 * "Gedik Piliç Bonfile Kg" -> "Gedik Piliç Tavuk Bonfile Kg") and falls back to
 * regex matching (`spec.re` + `!spec.excludeRe`), always preferring in-stock items.
 */
export function matchSokTrackedSpec(products, spec) {
  const list = Array.isArray(products) ? products : [];
  const targetId = spec?.productId ? String(spec.productId) : null;

  const idMatches = targetId ? list.filter((p) => p?.id && String(p.id) === targetId) : [];
  const inStockIdMatch = idMatches.find((p) => p.in_stock !== false);
  if (inStockIdMatch) {
    return { match: inStockIdMatch, outOfStockMatch: null, matchedBy: 'product_id' };
  }

  const regexMatches = list.filter((p) => {
    const normName = normalizeTrLower(p?.name);
    return (
      Boolean(normName) &&
      spec.re.test(normName) &&
      (!spec.excludeRe || !spec.excludeRe.test(normName))
    );
  });
  const inStockRegexMatch = regexMatches.find((p) => p.in_stock !== false);
  if (inStockRegexMatch) {
    return { match: inStockRegexMatch, outOfStockMatch: null, matchedBy: 'regex' };
  }

  const outOfStockMatch = idMatches[0] || regexMatches[0] || null;
  return {
    match: null,
    outOfStockMatch,
    matchedBy: idMatches[0] ? 'product_id' : regexMatches[0] ? 'regex' : null,
  };
}

/**
 * Classifies ŞOK Market collection status without hiding genuine source degradation:
 * - `'error'` if 0 parsed products or 0 tracked SKUs matched.
 * - `'ok'` if all tracked SKUs matched, OR if all search queries succeeded with zero
 *   unexplained missing SKUs and at most `maxVerifiedOosForOk` verified store stockouts.
 * - `'partial'` on ANY unexplained missing SKU, >`maxVerifiedOosForOk` OOS SKUs,
 *   or failed/blocked search queries while SKUs are missing.
 */
export function classifySokMarketStatus({
  productCount,
  trackedMatched,
  unexplainedMissingCount,
  outOfStockCount,
  allQueriesOk,
  maxVerifiedOosForOk = SOK_MAX_VERIFIED_OOS_FOR_OK,
}) {
  if (productCount <= 0 || trackedMatched <= 0) return 'error';
  if (unexplainedMissingCount === 0 && outOfStockCount === 0) return 'ok';
  if (
    allQueriesOk &&
    unexplainedMissingCount === 0 &&
    outOfStockCount <= maxVerifiedOosForOk
  ) {
    return 'ok';
  }
  return 'partial';
}

export async function collectSokMarket() {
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
        product_count: 0,
        tracked_matched: 0,
        tracked_total: expectedTracked,
        expected_tracked_products: expectedTracked,
        missing_tracked_ids: SOK_TRACKED_SPECS.map((s) => s.itemId),
        out_of_stock_tracked_ids: [],
        unexplained_missing_tracked_ids: SOK_TRACKED_SPECS.map((s) => s.itemId),
        pdp_fallbacks: [],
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
        product_count: 0,
        tracked_matched: 0,
        tracked_total: expectedTracked,
        expected_tracked_products: expectedTracked,
        missing_tracked_ids: SOK_TRACKED_SPECS.map((s) => s.itemId),
        out_of_stock_tracked_ids: [],
        unexplained_missing_tracked_ids: SOK_TRACKED_SPECS.map((s) => s.itemId),
        pdp_fallbacks: [],
        tracked_items: {},
        elementary_baskets: {},
        sampled_products: [],
      },
    };
  }

  const trackedItems = {};
  const missingTrackedIds = [];
  const outOfStockTrackedIds = [];
  const unexplainedMissingIds = [];
  const unmatchedSpecsForPdp = [];
  let trackedMatched = 0;

  for (const spec of SOK_TRACKED_SPECS) {
    const { match, outOfStockMatch } = matchSokTrackedSpec(allProducts, spec);
    if (match) {
      trackedMatched += 1;
      trackedItems[spec.itemId] = {
        id: match.id,
        name: match.name,
        price_try: match.price_try,
        original_price_try: match.original_price_try,
        in_stock: match.in_stock,
        currency: 'TRY',
        url: match.url,
      };
    } else if (outOfStockMatch) {
      missingTrackedIds.push(spec.itemId);
      outOfStockTrackedIds.push(spec.itemId);
    } else {
      unmatchedSpecsForPdp.push(spec);
    }
  }

  // Targeted direct PDP fallback for SKUs absent from top-20 search results:
  // recovers items pushed past page 1 or renamed, and verifies genuine store stockouts (`hasStock: false`).
  const pdpFallbacks = [];
  let pdpBlocked = false;
  const eligiblePdpSpecs = unmatchedSpecsForPdp.filter((s) => s.productId || s.fallbackProductId);
  const shouldRunPdpFallback =
    allProducts.length > 0 &&
    !wafAborted &&
    unmatchedSpecsForPdp.length > 0 &&
    unmatchedSpecsForPdp.length <= SOK_MAX_PDP_FALLBACKS &&
    eligiblePdpSpecs.length > 0;

  const pdpResolvedByItem = new Map();
  if (shouldRunPdpFallback) {
    const pdpResults = await mapWithConcurrency(eligiblePdpSpecs, 2, async (spec) => {
      if (pdpBlocked) return null;
      const pdpId = String(spec.productId || spec.fallbackProductId);
      const pdpUrl = `https://www.sokmarket.com.tr/urun-p-${encodeURIComponent(pdpId)}`;
      const res = await fetchResource(pdpUrl);
      if (res.blocked) {
        pdpBlocked = true;
      }
      return { spec, pdpId, pdpUrl, res };
    });

    for (const r of pdpResults) {
      if (!r) continue;
      const { spec, pdpId, res } = r;
      const stats = {};
      const parsed = res.ok ? extractSokProductFromPdpFlight(res.text, res.finalUrl, stats) : null;
      const normName = normalizeTrLower(parsed?.name);
      const idMatches = Boolean(parsed?.id && String(parsed.id) === pdpId);
      const regexMatches = Boolean(
        normName && spec.re.test(normName) && (!spec.excludeRe || !spec.excludeRe.test(normName))
      );
      const verifiedIdentity = Boolean(parsed && (idMatches || regexMatches));

      pdpFallbacks.push({
        item_id: spec.itemId,
        product_id: pdpId,
        url: res.finalUrl,
        http_status: res.status,
        blocked: res.blocked,
        parsed: verifiedIdentity,
        in_stock: verifiedIdentity ? parsed.in_stock : null,
        price_try: verifiedIdentity ? parsed.price_try : null,
      });

      if (verifiedIdentity) {
        pdpResolvedByItem.set(spec.itemId, parsed);
      }
    }
  }

  for (const spec of unmatchedSpecsForPdp) {
    const pdpProduct = pdpResolvedByItem.get(spec.itemId);
    if (pdpProduct && pdpProduct.in_stock !== false && pdpProduct.price_try !== null) {
      trackedMatched += 1;
      trackedItems[spec.itemId] = {
        id: pdpProduct.id,
        name: pdpProduct.name,
        price_try: pdpProduct.price_try,
        original_price_try: pdpProduct.original_price_try ?? pdpProduct.price_try,
        in_stock: true,
        currency: 'TRY',
        url: pdpProduct.url,
        source_mode: 'pdp_fallback',
      };
      const key = `${String(pdpProduct.name || '').toLowerCase()}|${pdpProduct.price_try}`;
      if (pdpProduct.name && !seen.has(key)) {
        seen.add(key);
        allProducts.push(pdpProduct);
      }
    } else if (pdpProduct && pdpProduct.in_stock === false) {
      missingTrackedIds.push(spec.itemId);
      outOfStockTrackedIds.push(spec.itemId);
    } else {
      missingTrackedIds.push(spec.itemId);
      unexplainedMissingIds.push(spec.itemId);
    }
  }

  const elementaryBaskets = buildElementaryBaskets(allProducts, SOK_ELEMENTARY_BASKETS);

  const allQueriesOk =
    okCount === SOK_SEARCH_QUERIES.length && blockedCount === 0 && !pdpBlocked;
  const status = classifySokMarketStatus({
    productCount: allProducts.length,
    trackedMatched,
    unexplainedMissingCount: unexplainedMissingIds.length,
    outOfStockCount: outOfStockTrackedIds.length,
    allQueriesOk,
  });

  // F16: Eksik eşleşmeler şeffaf biçimde raporlanır; yalnızca doğrulanmış 1-2 geçici
  // mağaza stok dışı SKU (tüm aramalar HTTP 200 ve açıklanamayan eksik=0 iken) `ok` sayılır.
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
  } else if (status === 'partial') {
    const oosDetail =
      outOfStockTrackedIds.length > 0
        ? `; stok dışı: ${outOfStockTrackedIds.join(', ')}`
        : '';
    const unexplainedDetail =
      unexplainedMissingIds.length > 0
        ? `; açıklanamayan eksik: ${unexplainedMissingIds.join(', ')}`
        : '';
    warnings.push(
      `İzlenen SKU eşleşmesi eksik: ${trackedMatched}/${expectedTracked} (${allProducts.length} ürün ayrıştırıldı; eksik: ${missingTrackedIds.join(', ')}${oosDetail}${unexplainedDetail}).`
    );
  }
  for (const warning of warnings) {
    console.warn(`[collect_prices] sok_market: ${warning}`);
  }

  const note =
    status === 'ok' && outOfStockTrackedIds.length > 0
      ? `Doğrulanmış geçici mağaza stok dışı SKU (${outOfStockTrackedIds.length}/${expectedTracked}): ${outOfStockTrackedIds.join(', ')}`
      : null;

  return {
    status,
    data: {
      checked,
      product_count: allProducts.length,
      total_parsed_products: allProducts.length,
      tracked_matched: trackedMatched,
      tracked_total: expectedTracked,
      expected_tracked_products: expectedTracked,
      missing_tracked_ids: missingTrackedIds,
      out_of_stock_tracked_ids: outOfStockTrackedIds,
      unexplained_missing_tracked_ids: unexplainedMissingIds,
      pdp_fallbacks: pdpFallbacks,
      warnings,
      ...(note ? { note } : {}),
      tracked_items: trackedItems,
      elementary_baskets: elementaryBaskets,
      sampled_products: Object.values(trackedItems).length > 0
        ? Object.values(trackedItems)
        : allProducts.slice(0, 10),
    },
  };
}

// ---------------------------------------------------------------------------
// Source 8: Professional Licensing & International Language Exams
//   - TCMB Official USD/TRY XML (`https://www.tcmb.gov.tr/kurlar/today.xml`)
//     -> TOEFL iBT ($185), CFA Level I Early ($1,140), CompTIA Security+ ($439), AWS Cloud Practitioner ($100)
//   - SPL Official Tariff Table (`https://spl.com.tr/ucret-tarifesi/`)
//     -> SPL e-LS Modül Ücreti (Öğrenci <25 & Standart)
//   - IDP Turkey Official IELTS Table (`https://ielts.idp.com/turkey/test-dates`)
//     -> IELTS Academic / General Training (Bilgisayarlı)
// ---------------------------------------------------------------------------

const TCMB_TODAY_XML_URL = 'https://www.tcmb.gov.tr/kurlar/today.xml';
const SPL_TARIFF_URL = 'https://spl.com.tr/ucret-tarifesi/';
const IDP_IELTS_TURKEY_URL = 'https://ielts.idp.com/turkey/test-dates';

function extractHtmlTableRows(html) {
  if (!html) return [];
  return [...String(html).matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
    .map((rowMatch) =>
      [...rowMatch[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((cellMatch) =>
        decodeHtmlEntities(cellMatch[1].replace(/<[^>]+>/g, ' '))
          .replace(/\s+/g, ' ')
          .trim()
      )
    )
    .filter((cells) => cells.length >= 2);
}

/**
 * Parses TCMB `today.xml` and returns official USD ForexSelling rate and bulletin date.
 */
export function parseTcmbUsdSelling(xml) {
  if (!xml || typeof xml !== 'string') return null;
  const dateAttr = xml.match(/Tarih=["'](\d{2}\.\d{2}\.\d{4})["']/i)?.[1] || null;
  const usdBlock = xml.match(/<Currency\b[^>]*Kod=["']USD["'][^>]*>([\s\S]*?)<\/Currency>/i)?.[1];
  if (!usdBlock) return null;
  const sellingRaw = usdBlock.match(/<ForexSelling>\s*([0-9]+(?:\.[0-9]+)?)\s*<\/ForexSelling>/i)?.[1];
  const selling = sellingRaw ? Number(sellingRaw) : NaN;
  if (!Number.isFinite(selling) || selling <= 1 || selling > 10_000) return null;

  let bulletinDateIso = null;
  if (dateAttr) {
    const [dd, mm, yyyy] = dateAttr.split('.');
    bulletinDateIso = `${yyyy}-${mm}-${dd}`;
  }
  return {
    usd_forex_selling: selling,
    bulletin_date: bulletinDateIso,
  };
}

/**
 * Parses `https://spl.com.tr/ucret-tarifesi/` HTML tariff table.
 */
export function parseSplTariffTable(html) {
  if (!html || typeof html !== 'string') return null;
  const stripped = decodeHtmlEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  ).replace(/\s+/g, ' ');
  const effMatch = stripped.match(/(\d{2})\.(\d{2})\.(\d{4})\s*tarihi\s*itibar/i);
  const effectiveDate = effMatch ? `${effMatch[3]}-${effMatch[2]}-${effMatch[1]}` : null;

  const rows = extractHtmlTableRows(html);
  let standardModuleTry = null;
  let studentModuleTry = null;
  let protocolStudentModuleTry = null;
  let licenseApplicationTry = null;

  for (const row of rows) {
    const label = normalizeTrLower(row[0]);
    const price = parseTurkishNumber(row[1]);
    if (price === null || price <= 0) continue;

    if (
      /elektronik\s+lisanslama\s+s[ıi]navlar[ıi]\s+mod[üu]l/.test(label) &&
      /protokol/.test(label)
    ) {
      protocolStudentModuleTry = price;
    } else if (
      /elektronik\s+lisanslama\s+s[ıi]navlar[ıi]\s+mod[üu]l/.test(label) &&
      /[üu]niversite\s+[öo][ğg]rencileri/.test(label)
    ) {
      studentModuleTry = price;
    } else if (
      /elektronik\s+lisanslama\s+s[ıi]navlar[ıi]\s+mod[üu]l/.test(label) &&
      !/[öo][ğg]renci/.test(label)
    ) {
      standardModuleTry = price;
    } else if (/^lisans\s+ba[şs]vuru\s+[üu]creti/.test(label)) {
      licenseApplicationTry = price;
    }
  }

  if (studentModuleTry === null && standardModuleTry === null) return null;
  return {
    effective_date: effectiveDate,
    student_module_try: studentModuleTry,
    standard_module_try: standardModuleTry,
    protocol_student_module_try: protocolStudentModuleTry,
    license_application_try: licenseApplicationTry,
  };
}

function parseIdpTryCell(raw) {
  if (!raw || typeof raw !== 'string') return null;
  // IDP Turkey prints prices like `TL 14,000` (English comma thousands) or `14.000 TL`.
  const match = raw.match(/(?:TL|TRY|₺)?\s*(\d{1,3}(?:[.,]\d{3})+|\d{4,6})(?:\s*(?:TL|TRY|₺))?/i);
  if (!match) return null;
  const digitsOnly = match[1].replace(/[.,]/g, '');
  const val = Number(digitsOnly);
  if (!Number.isFinite(val) || val < 1_000 || val > 200_000) return null;
  return val;
}

/**
 * Parses `https://ielts.idp.com/turkey/test-dates` HTML fee table.
 */
export function parseIdpIeltsTurkeyFees(html) {
  if (!html || typeof html !== 'string') return null;
  const rows = extractHtmlTableRows(html);
  let academicGeneralTry = null;
  let ukviTry = null;
  let lifeSkillsTry = null;

  for (const row of rows) {
    // Use ASCII/English lowercase because Turkish toLocaleLowerCase('tr-TR') turns 'I' into 'ı' ('ıelts').
    const label = String(row[0] || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const price = parseIdpTryCell(row[1]);
    if (price === null) continue;

    if (/ukvi/.test(label)) {
      if (ukviTry === null) ukviTry = price;
    } else if (/life\s*skills/.test(label)) {
      if (lifeSkillsTry === null) lifeSkillsTry = price;
    } else if (/ielts\s+academic/.test(label) && /general\s+training/.test(label)) {
      if (academicGeneralTry === null) academicGeneralTry = price;
    } else if (/ielts\s+academic/.test(label) && academicGeneralTry === null) {
      academicGeneralTry = price;
    }
  }

  if (academicGeneralTry === null && ukviTry === null) return null;
  return {
    academic_general_try: academicGeneralTry,
    ukvi_try: ukviTry,
    life_skills_try: lifeSkillsTry,
  };
}

export async function collectProfessionalAndIntlExams() {
  const [tcmbRes, splRes, idpRes] = await Promise.all([
    fetchResource(TCMB_TODAY_XML_URL),
    fetchResource(SPL_TARIFF_URL),
    fetchResource(IDP_IELTS_TURKEY_URL),
  ]);

  const trackedItems = {};
  const warnings = [];
  const subSources = {};

  // 1. TCMB USD/TRY -> USD-denominated international exams (TOEFL, CFA, Security+, AWS)
  const tcmbParsed = tcmbRes.ok ? parseTcmbUsdSelling(tcmbRes.text) : null;
  subSources.tcmb_usd = {
    url: TCMB_TODAY_XML_URL,
    ok: Boolean(tcmbParsed),
    http_status: tcmbRes.status,
    usd_forex_selling: tcmbParsed?.usd_forex_selling ?? null,
    bulletin_date: tcmbParsed?.bulletin_date ?? null,
    error: tcmbParsed ? null : tcmbRes.error || 'USD ForexSelling parse failed',
  };
  if (tcmbParsed) {
    const rate = tcmbParsed.usd_forex_selling;
    for (const spec of USD_INDEXED_EXAM_SPECS) {
      const priceTry = round2Strict(spec.usdFee * rate);
      trackedItems[spec.itemId] = {
        name: spec.name,
        price_try: priceTry,
        usd_fee: spec.usdFee,
        tcmb_usd_selling: rate,
        detail: `$${spec.usdFee} USD × TCMB döviz satış (${rate.toFixed(4)} TL${tcmbParsed.bulletin_date ? `, ${tcmbParsed.bulletin_date}` : ''})`,
        url: TCMB_TODAY_XML_URL,
      };
    }
  } else {
    warnings.push(`TCMB USD kuru alınamadı: ${subSources.tcmb_usd.error}`);
  }

  // 2. SPL Official Tariff Table -> SPL e-LS Öğrenci & Standart
  const splParsed = splRes.ok ? parseSplTariffTable(splRes.text) : null;
  subSources.spl_tariff = {
    url: SPL_TARIFF_URL,
    ok: Boolean(splParsed),
    http_status: splRes.status,
    effective_date: splParsed?.effective_date ?? null,
    student_module_try: splParsed?.student_module_try ?? null,
    standard_module_try: splParsed?.standard_module_try ?? null,
    protocol_student_module_try: splParsed?.protocol_student_module_try ?? null,
    license_application_try: splParsed?.license_application_try ?? null,
    error: splParsed ? null : splRes.error || 'SPL tariff table parse failed',
  };
  if (splParsed) {
    const effSuffix = splParsed.effective_date ? ` (${splParsed.effective_date} tarifesi)` : '';
    if (splParsed.student_module_try !== null) {
      trackedItems.spl_els_modul_ogrenci = {
        name: 'SPL e-LS Modül Ücreti (Üniversite Öğrencisi)',
        price_try: splParsed.student_module_try,
        detail: `SPL resmi tablo · öğrenci modül${effSuffix}`,
        url: SPL_TARIFF_URL,
      };
    }
    if (splParsed.standard_module_try !== null) {
      trackedItems.spl_els_modul_standart = {
        name: 'SPL e-LS Modül Ücreti (Standart)',
        price_try: splParsed.standard_module_try,
        detail: `SPL resmi tablo · standart modül${effSuffix}`,
        url: SPL_TARIFF_URL,
      };
    }
  } else {
    warnings.push(`SPL ücret tarifesi alınamadı: ${subSources.spl_tariff.error}`);
  }

  // 3. IDP Turkey IELTS Official Table -> IELTS Academic
  const idpParsed = idpRes.ok ? parseIdpIeltsTurkeyFees(idpRes.text) : null;
  subSources.idp_ielts = {
    url: IDP_IELTS_TURKEY_URL,
    ok: Boolean(idpParsed?.academic_general_try),
    http_status: idpRes.status,
    academic_general_try: idpParsed?.academic_general_try ?? null,
    ukvi_try: idpParsed?.ukvi_try ?? null,
    life_skills_try: idpParsed?.life_skills_try ?? null,
    error: idpParsed?.academic_general_try ? null : idpRes.error || 'IDP IELTS table parse failed',
  };
  if (idpParsed?.academic_general_try !== null && idpParsed?.academic_general_try !== undefined) {
    trackedItems.ielts_academic_tr = {
      name: 'IELTS Academic Sınav Ücreti (IDP Türkiye)',
      price_try: idpParsed.academic_general_try,
      detail: `IDP Türkiye resmi tablo · bilgisayarlı IELTS Academic/GT`,
      url: IDP_IELTS_TURKEY_URL,
    };
  } else {
    warnings.push(`IDP IELTS tarifesi alınamadı: ${subSources.idp_ielts.error}`);
  }

  const allExpectedIds = [
    ...USD_INDEXED_EXAM_SPECS.map((s) => s.itemId),
    ...LIVE_EXAM_TARIFF_SPECS.map((s) => s.itemId),
  ];
  const missingTrackedIds = allExpectedIds.filter(
    (id) => !Object.prototype.hasOwnProperty.call(trackedItems, id)
  );
  const trackedMatched = allExpectedIds.length - missingTrackedIds.length;

  let status = 'ok';
  if (trackedMatched === 0) {
    const allBlocked = [tcmbRes, splRes, idpRes].every((r) => r.blocked);
    status = allBlocked ? 'blocked' : 'error';
  } else if (missingTrackedIds.length > 0) {
    status = 'partial';
  }

  return {
    status,
    data: {
      tracked_matched: trackedMatched,
      tracked_total: allExpectedIds.length,
      missing_tracked_ids: missingTrackedIds,
      tcmb_usd_selling: tcmbParsed?.usd_forex_selling ?? null,
      tcmb_bulletin_date: tcmbParsed?.bulletin_date ?? null,
      spl_effective_date: splParsed?.effective_date ?? null,
      sub_sources: subSources,
      warnings,
      tracked_items: trackedItems,
    },
  };
}

// ---------------------------------------------------------------------------
// Safe runner & snapshot persistence
// ---------------------------------------------------------------------------

export async function runSourceSafely(name, fn) {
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
    }
  }

  return { dryRun, outputPath, healthReportPath, allowUnhealthy };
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

    // When both are partial or ok with tracked_items, preserve union of tracked_items and keep the richer source
    if (prevRank === nextRank && (prevSource.status === 'partial' || prevSource.status === 'ok')) {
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
        const outOfStockIds = Array.isArray(base.data?.out_of_stock_tracked_ids)
          ? base.data.out_of_stock_tracked_ids.filter((id) => !Object.prototype.hasOwnProperty.call(combinedTracked, id))
          : undefined;
        const unexplainedMissingIds = Array.isArray(base.data?.unexplained_missing_tracked_ids)
          ? base.data.unexplained_missing_tracked_ids.filter((id) => !Object.prototype.hasOwnProperty.call(combinedTracked, id))
          : undefined;
        const nextStatus =
          prevSource.status === 'ok' || (totalExpected > 0 && matchedCount >= totalExpected)
            ? 'ok'
            : 'partial';
        merged[key] = {
          ...base,
          status: nextStatus,
          data: {
            ...base.data,
            tracked_items: combinedTracked,
            tracked_matched: matchedCount,
            missing_tracked_ids: missingIds,
            ...(outOfStockIds !== undefined ? { out_of_stock_tracked_ids: outOfStockIds } : {}),
            ...(unexplainedMissingIds !== undefined
              ? { unexplained_missing_tracked_ids: unexplainedMissingIds }
              : {}),
          },
        };
        continue;
      }

      if (prevSource.status === 'partial' && sourceCompletenessScore(prevSource) > sourceCompletenessScore(nextSource)) {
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
      sync_status: computeSourceSyncStatus(sources),
      sources,
    };
  } else if (!mergedRun.sync_status && mergedRun.sources) {
    mergedRun = {
      ...mergedRun,
      sync_status: computeSourceSyncStatus(mergedRun.sources),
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
// `audit_only`: veri izleme/teşhis amaçlı toplanır, otomatik fiyat eşlemesi yoktur.
export const BASE_SOURCE_SYNC_STATUS = Object.freeze({
  webtufe: 'synced',
  cati_acik_bufe: 'synced',
  atatepe_cafe: 'synced',
  hacettepe_sksdb: 'partial_sync_atletik_tariff',
  osym_fees: 'audit_only',
  ofisgross: 'synced',
  sok_market: 'synced',
  professional_exams: 'synced',
});

/**
 * Derives per-run `sync_status` dynamically from each source's actual collection
 * health instead of reporting hardcoded `'synced'` on partial/blocked/error runs.
 *
 * @param {Record<string, { status?: string }>} sources
 * @param {Record<string, string>} [baseConfig]
 * @returns {Record<string, string>}
 */
export function computeSourceSyncStatus(sources, baseConfig = BASE_SOURCE_SYNC_STATUS) {
  const result = {};
  const keys = new Set([...Object.keys(baseConfig), ...Object.keys(sources || {})]);
  for (const key of keys) {
    const baseMode = baseConfig[key] || 'unknown';
    const src = sources?.[key];
    if (!src || typeof src !== 'object') {
      if (Object.prototype.hasOwnProperty.call(baseConfig, key)) {
        result[key] = 'not_run';
      }
      continue;
    }
    const status = src.status;
    if (status === 'ok') {
      result[key] = baseMode;
    } else if (status === 'partial') {
      if (baseMode === 'audit_only') {
        result[key] = 'partial_audit';
      } else if (baseMode.startsWith('partial_sync')) {
        result[key] = baseMode;
      } else {
        result[key] = 'partial_sync';
      }
    } else if (status === 'blocked') {
      result[key] = 'blocked';
    } else {
      result[key] = 'sync_error';
    }
  }
  return result;
}

async function main() {
  const { dryRun, outputPath, healthReportPath, allowUnhealthy } = parseCliArgs(
    process.argv.slice(2)
  );
  const now = new Date();
  const timestampUtc = now.toISOString();
  const dateStr = timestampUtc.slice(0, 10);

  console.log(`[collect_prices] Starting snapshot run for ${dateStr} (${timestampUtc})${dryRun ? ' [DRY RUN]' : ''}`);

  const collectors = [
    ['webtufe', collectWebTufe],
    ['cati_acik_bufe', collectCatiAcikBufe],
    ['atatepe_cafe', collectAtatepeCafe],
    ['hacettepe_sksdb', collectHacettepeSksdb],
    ['osym_fees', collectOsymFees],
    ['ofisgross', collectOfisgross],
    ['sok_market', collectSokMarket],
    ['professional_exams', collectProfessionalAndIntlExams],
  ];

  const entries = await Promise.all(
    collectors.map(async ([key, fn]) => [key, await runSourceSafely(key, fn)])
  );

  const sources = Object.fromEntries(entries);
  const health = evaluateCollectionHealth(sources, { date: dateStr, timestampUtc });
  const { summary } = health;
  const syncStatus = computeSourceSyncStatus(sources);

  for (const [key, res] of entries) {
    console.log(
      `  - ${key.padEnd(16)} status=${res.status.padEnd(7)} duration=${res.duration_ms}ms sync_status=${syncStatus[key] || 'unknown'}`
    );
  }

  if (healthReportPath) {
    writeJsonAtomic(healthReportPath, { ...health, sync_status: syncStatus }, { backup: false });
  }

  const runEntry = {
    date: dateStr,
    timestamp_utc: timestampUtc,
    summary,
    sync_status: syncStatus,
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
