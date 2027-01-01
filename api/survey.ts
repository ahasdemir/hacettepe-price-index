/**
 * Hacettepe Öğrenci Harcama Anketi — Vercel Serverless Function (Node.js runtime)
 *
 * - GET /api/survey: Checks in-memory whether the requester is on Hacettepe
 *   University's network (AS24922 / RIPE NCC IPv4 & IPv6 blocks) and returns
 *   `{ ok: true, eligible: boolean }`. Never stores, logs, or echoes IP addresses.
 *   Enforces strict origin/Sec-Fetch-Site checks without wildcard CORS to prevent
 *   cross-origin campus-presence oracle probes.
 * - POST /api/survey: Enforces strict Origin + Sec-Fetch-Site (`same-origin`) +
 *   `Content-Type: application/json`, Hacettepe AS24922 IP restriction,
 *   privacy-preserving HMAC-SHA256 rate limiting, and UTF-8 byte-accurate payload
 *   limits. Accepts monthly TRY expenditure amounts across 9 COICOP-aligned
 *   student spending groups, validates totals in memory only (never persisting
 *   `total_try` or raw TL amounts), rounds normalized shares to 1 decimal place
 *   summing to 100.0%, and commits the privacy-minimized JSON response to GitHub
 *   using a neutral bot author/committer and UTC-hour-truncated timestamp.
 *
 * Zero external npm dependencies (Node.js built-ins only).
 */

import { createHmac, randomBytes } from 'node:crypto';
import surveyRules from '../shared/survey_rules.json';

const SURVEY_GROUPS: readonly string[] = surveyRules.SURVEY_GROUPS;

type SurveyGroupKey = string;

/**
 * Official Hacettepe University (AS24922 / ORG-HU7-RIPE) IP allocations
 * verified against RIPE NCC / ULAKNET records.
 */
export const HACETTEPE_IP_CIDRS: readonly string[] = [
  '193.140.216.0/21', // 193.140.216.0 – 193.140.223.255
  '193.140.224.0/20', // 193.140.224.0 – 193.140.239.255
  '194.27.160.0/21', // 194.27.160.0 – 194.27.167.255
  '2001:a98:70::/48', // Hacettepe University ULAKNET IPv6 block
] as const;

/**
 * Strict default production allowlist for CORS / Origin validation.
 * Additional origins may be configured via comma-separated `SURVEY_ALLOWED_ORIGINS`.
 */
export const DEFAULT_ALLOWED_ORIGINS: readonly string[] = [
  'https://hutufe.hasdemir.me',
  'https://hacettepe-price-index.vercel.app',
] as const;

const LOCAL_DEV_ORIGIN_RE = /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/;

const ALLOWED_CAMPUS = new Set<string>(surveyRules.DEMOGRAPHIC_OPTIONS.campus);
const ALLOWED_HOUSING = new Set<string>(surveyRules.DEMOGRAPHIC_OPTIONS.housing);
const ALLOWED_DEGREE = new Set<string>(surveyRules.DEMOGRAPHIC_OPTIONS.degree);
const ALLOWED_GRADE = new Set<string>(surveyRules.DEMOGRAPHIC_OPTIONS.grade);

const MIN_ACTIVE_GROUPS = surveyRules.MIN_ACTIVE_GROUPS;
const MIN_TOTAL_TRY = surveyRules.MIN_TOTAL_TRY;
const MAX_TOTAL_TRY = surveyRules.MAX_TOTAL_TRY;
const MAX_BODY_BYTES = 16 * 1024;

export const GITHUB_FETCH_TIMEOUT_MS = 10_000;
export const GITHUB_MAX_ATTEMPTS = 3;
const GITHUB_RETRY_BASE_DELAY_MS = 250;
const GITHUB_RETRY_MAX_DELAY_MS = 3_000;
const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const DEFAULT_RATE_LIMIT_MAX = 5;
const DEFAULT_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_IN_MEMORY_RATE_LIMIT_ENTRIES = 2048;

const DEFAULT_GITHUB_REPO = 'ahasdemir/hacettepe-price-index';
const DEFAULT_GITHUB_BRANCH = 'main';
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

export const DEFAULT_COMMIT_AUTHOR_NAME = 'github-actions[bot]';
export const DEFAULT_COMMIT_AUTHOR_EMAIL =
  '41898282+github-actions[bot]@users.noreply.github.com';

/**
 * Ephemeral per-process secret mixed with the UTC date (and optional
 * `SURVEY_RATE_LIMIT_SALT`) so rate-limit keys are opaque daily-rotating
 * HMAC-SHA256 digests and raw client IPs are never retained in memory or logs.
 */
const EPHEMERAL_BOOT_SALT = randomBytes(32).toString('hex');

export interface SurveyRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  socket?: { remoteAddress?: string };
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
  pause?: () => void;
  destroy?: (error?: Error) => void;
}

export interface SurveyResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string) => void;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

/**
 * Extension hook for distributed rate limiting (e.g. Upstash Redis / Vercel KV).
 *
 * The default `InMemoryRateLimitStore` provides best-effort per-instance burst
 * protection with zero external dependencies. Because serverless instances do
 * not share memory across cold starts or concurrent workers, production
 * deployments that provision Upstash Redis or Vercel KV can register a shared
 * store via `setRateLimitStore(...)` using the opaque HMAC key passed here.
 */
export interface RateLimitStore {
  consume(
    hashedKey: string,
    limit: number,
    windowMs: number,
    nowMs: number
  ): Promise<RateLimitResult> | RateLimitResult;
  reset?(): void;
}

interface RateLimitBucket {
  count: number;
  resetAt: number;
}

export class InMemoryRateLimitStore implements RateLimitStore {
  private readonly buckets = new Map<string, RateLimitBucket>();

  consume(
    hashedKey: string,
    limit: number,
    windowMs: number,
    nowMs: number
  ): RateLimitResult {
    this.pruneExpired(nowMs);

    const existing = this.buckets.get(hashedKey);
    if (!existing || existing.resetAt <= nowMs) {
      if (this.buckets.size >= MAX_IN_MEMORY_RATE_LIMIT_ENTRIES) {
        // Evict oldest insertion entry to keep memory strictly bounded
        const oldestKey = this.buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this.buckets.delete(oldestKey);
        }
      }
      this.buckets.set(hashedKey, { count: 1, resetAt: nowMs + windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, limit - 1),
        retryAfterSeconds: 0,
      };
    }

    if (existing.count >= limit) {
      const retryAfterSeconds = Math.max(
        1,
        Math.ceil((existing.resetAt - nowMs) / 1000)
      );
      return {
        allowed: false,
        remaining: 0,
        retryAfterSeconds,
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, limit - existing.count),
      retryAfterSeconds: 0,
    };
  }

  reset(): void {
    this.buckets.clear();
  }

  private pruneExpired(nowMs: number): void {
    if (this.buckets.size < 64) return;
    for (const [key, bucket] of this.buckets.entries()) {
      if (bucket.resetAt <= nowMs) {
        this.buckets.delete(key);
      }
    }
  }
}

const defaultRateLimitStore = new InMemoryRateLimitStore();
let activeRateLimitStore: RateLimitStore = defaultRateLimitStore;

export function setRateLimitStore(store: RateLimitStore | null): void {
  activeRateLimitStore = store ?? defaultRateLimitStore;
}

export function resetRateLimitStore(): void {
  activeRateLimitStore.reset?.();
  if (activeRateLimitStore !== defaultRateLimitStore) {
    defaultRateLimitStore.reset();
  }
}

interface AnonymousDemographics {
  campus: string | null;
  housing: string | null;
  degree: string | null;
  grade: string | null;
}

interface StoredSurveyResponse {
  schema_version: 1;
  id: string;
  submitted_at: string;
  shares: Record<SurveyGroupKey, number>;
  demographics: AnonymousDemographics;
}

function getEnv(key: string): string | undefined {
  const proc = (
    globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> };
    }
  ).process;
  const val = proc?.env?.[key];
  return typeof val === 'string' && val.trim().length > 0 ? val.trim() : undefined;
}

function parsePositiveIntEnv(key: string, fallback: number): number {
  const raw = getEnv(key);
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

function parseNonNegativeIntEnv(key: string, fallback: number): number {
  const raw = getEnv(key);
  if (!raw || !/^\d+$/.test(raw)) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : fallback;
}

function sleep(ms: number): Promise<void> {
  if (ms <= 0) return Promise.resolve();
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isRetryableGitHubStatus(status: number): boolean {
  return status === 429 || (status >= 500 && status <= 599);
}

function computeGitHubRetryDelayMs(attempt: number, headers?: Headers | null): number {
  const baseDelay = parseNonNegativeIntEnv(
    'SURVEY_GITHUB_RETRY_DELAY_MS',
    GITHUB_RETRY_BASE_DELAY_MS
  );
  if (baseDelay === 0) return 0;

  const retryAfterRaw = headers?.get?.('retry-after');
  if (retryAfterRaw) {
    const secs = Number(retryAfterRaw);
    if (Number.isFinite(secs) && secs >= 0) {
      return Math.min(secs * 1000, GITHUB_RETRY_MAX_DELAY_MS);
    }
    const atMs = Date.parse(retryAfterRaw);
    if (Number.isFinite(atMs)) {
      return Math.max(0, Math.min(atMs - Date.now(), GITHUB_RETRY_MAX_DELAY_MS));
    }
  }
  return Math.min(baseDelay * 2 ** (attempt - 1), GITHUB_RETRY_MAX_DELAY_MS);
}

async function safeReadResponseSnippet(res: Response): Promise<string | null> {
  try {
    if (typeof res.text !== 'function') return null;
    const raw = await res.text();
    const cleaned = raw.replace(/\s+/g, ' ').trim();
    if (!cleaned) return null;
    return cleaned.length > 500 ? `${cleaned.slice(0, 500)}…` : cleaned;
  } catch {
    return null;
  }
}

function logGitHubStorageError(payload: Record<string, unknown>): void {
  console.error(
    JSON.stringify({
      event: 'survey_github_storage_error',
      ...payload,
    })
  );
}

async function verifyGitHubFileExists(
  apiUrl: string,
  githubBranch: string,
  headers: Record<string, string>,
  filePath: string
): Promise<boolean> {
  try {
    const checkUrl = `${apiUrl}?ref=${encodeURIComponent(githubBranch)}`;
    const res = await fetch(checkUrl, {
      method: 'GET',
      headers,
      signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
    });
    if (res.ok) return true;
    if (res.status !== 404) {
      const errorBody = await safeReadResponseSnippet(res);
      logGitHubStorageError({
        phase: 'idempotency_check',
        status: res.status,
        file_path: filePath,
        error_body: errorBody,
      });
    }
    return false;
  } catch (err) {
    logGitHubStorageError({
      phase: 'idempotency_check_network_error',
      file_path: filePath,
      error_name: err instanceof Error ? err.name : 'UnknownError',
      error_message: err instanceof Error ? err.message : String(err),
    });
    return false;
  }
}

function getHeaderValue(
  headers: Record<string, string | string[] | undefined> | undefined,
  name: string
): string | undefined {
  if (!headers) return undefined;
  const target = name.toLowerCase();
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== target) continue;
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed.length > 0) return trimmed;
    } else if (Array.isArray(value)) {
      const joined = value
        .map((v) => v.trim())
        .filter((v) => v.length > 0)
        .join(',');
      if (joined.length > 0) return joined;
    }
  }
  return undefined;
}

function isLocalDevMode(): boolean {
  const vercelEnv = getEnv('VERCEL_ENV')?.toLowerCase();
  if (vercelEnv === 'production') return false;
  if (vercelEnv === 'development') return true;
  if (getEnv('VERCEL') === '1') return false;

  const devFlag = getEnv('SURVEY_DEV_MODE')?.toLowerCase();
  if (devFlag === 'true') return true;

  const nodeEnv = getEnv('NODE_ENV')?.toLowerCase();
  return nodeEnv === 'development';
}

function isPreviewMode(): boolean {
  return getEnv('VERCEL_ENV')?.toLowerCase() === 'preview';
}

function isLocalDevIpFallbackAllowed(): boolean {
  // Never trust spoofable proxy headers on Vercel deployments
  if (getEnv('VERCEL') === '1') return false;
  if (getEnv('VERCEL_ENV')?.toLowerCase() === 'production') return false;

  const devFlag = getEnv('SURVEY_DEV_MODE')?.toLowerCase();
  if (devFlag === 'true') return true;

  const nodeEnv = getEnv('NODE_ENV')?.toLowerCase();
  return nodeEnv === 'development' || nodeEnv === 'test';
}

export function normalizeOrigin(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed.toLowerCase() === 'null') return null;

  try {
    const url = new URL(trimmed);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;
    if ((url.pathname !== '/' && url.pathname !== '') || url.search || url.hash) {
      return null;
    }
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
}

export function getAllowedOrigins(): Set<string> {
  const allowed = new Set<string>(DEFAULT_ALLOWED_ORIGINS);

  const configured = getEnv('SURVEY_ALLOWED_ORIGINS');
  if (configured) {
    for (const part of configured.split(',')) {
      const normalized = normalizeOrigin(part);
      if (normalized) allowed.add(normalized);
    }
  }

  // Only allow VERCEL_URL / VERCEL_BRANCH_URL in explicit non-production modes
  if (isPreviewMode() || isLocalDevMode()) {
    for (const envKey of ['VERCEL_URL', 'VERCEL_BRANCH_URL']) {
      const rawHost = getEnv(envKey);
      if (!rawHost) continue;
      const candidate = /^https?:\/\//i.test(rawHost)
        ? rawHost
        : `https://${rawHost}`;
      const normalized = normalizeOrigin(candidate);
      if (normalized) allowed.add(normalized);
    }
  }

  // Localhost origins are only allowed in explicit local dev mode (never production/preview)
  if (isLocalDevMode()) {
    allowed.add('http://localhost:5173');
    allowed.add('http://127.0.0.1:5173');
    allowed.add('http://localhost:3000');
    allowed.add('http://127.0.0.1:3000');
    allowed.add('http://localhost:4173');
    allowed.add('http://127.0.0.1:4173');
  }

  return allowed;
}

export function isOriginAllowed(rawOrigin: string): boolean {
  const normalized = normalizeOrigin(rawOrigin);
  if (!normalized) return false;
  if (getAllowedOrigins().has(normalized)) return true;
  if (isLocalDevMode() && LOCAL_DEV_ORIGIN_RE.test(normalized)) return true;
  return false;
}

export function hashClientIpForRateLimit(ip: string, now = new Date()): string {
  const utcDay = now.toISOString().slice(0, 10);
  const configuredSalt = getEnv('SURVEY_RATE_LIMIT_SALT') ?? '';
  const dailyKey = `${EPHEMERAL_BOOT_SALT}:${configuredSalt}:${utcDay}`;
  return createHmac('sha256', dailyKey).update(ip).digest('hex');
}

export function normalizeIpString(raw: string): string | null {
  let ip = raw.trim();
  if (!ip) return null;

  // Handle comma-separated proxy chains by selecting the RIGHTMOST non-empty entry
  // (platform/edge proxies append on the right; clients can only spoof left entries)
  if (ip.includes(',')) {
    const parts = ip
      .split(',')
      .map((part) => part.trim())
      .filter((part) => part.length > 0);
    if (parts.length === 0) return null;
    ip = parts[parts.length - 1];
  }
  if (!ip) return null;

  // Strip IPv6 brackets and optional port: "[2001:a98:70::1]:443" -> "2001:a98:70::1"
  if (ip.startsWith('[')) {
    const closeIdx = ip.indexOf(']');
    if (closeIdx === -1) return null;
    ip = ip.slice(1, closeIdx);
  } else {
    // Strip port from IPv4:port (IPv6 always has at least two colons)
    const firstColon = ip.indexOf(':');
    if (firstColon !== -1 && ip.indexOf(':', firstColon + 1) === -1) {
      ip = ip.slice(0, firstColon);
    }
  }

  // Strip IPv6 zone index if present (e.g. "fe80::1%eth0")
  const pctIdx = ip.indexOf('%');
  if (pctIdx !== -1) {
    ip = ip.slice(0, pctIdx);
  }

  ip = ip.trim();
  return ip.length > 0 ? ip : null;
}

export function extractClientIp(req: SurveyRequest): string | null {
  // Always prefer Vercel platform-set header (overwritten by Vercel Edge; cannot be spoofed)
  const vercelForwarded = getHeaderValue(req.headers, 'x-vercel-forwarded-for');
  if (vercelForwarded) {
    const normalized = normalizeIpString(vercelForwarded);
    if (normalized) return normalized;
  }

  // Only fall back to proxy/socket headers in explicit local dev or test mode
  if (!isLocalDevIpFallbackAllowed()) {
    return null;
  }

  const devCandidates = [
    getHeaderValue(req.headers, 'x-real-ip'),
    getHeaderValue(req.headers, 'x-forwarded-for'),
    req.socket?.remoteAddress,
  ];

  for (const candidate of devCandidates) {
    if (!candidate) continue;
    const normalized = normalizeIpString(candidate);
    if (normalized) return normalized;
  }
  return null;
}

export function parseIpv4(ip: string): number | null {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let result = 0;
  for (const part of parts) {
    if (!/^(0|[1-9]\d{0,2})$/.test(part)) return null;
    const octet = Number(part);
    if (octet < 0 || octet > 255) return null;
    result = ((result << 8) | octet) >>> 0;
  }
  return result;
}

function expandIpv6Side(parts: string[]): number[] | null {
  const out: number[] = [];
  for (let i = 0; i < parts.length; i += 1) {
    const part = parts[i];
    if (part.includes('.')) {
      // Embedded IPv4 is only valid as the final element
      if (i !== parts.length - 1) return null;
      const v4 = parseIpv4(part);
      if (v4 === null) return null;
      out.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
    } else {
      if (!/^[0-9a-fA-F]{1,4}$/.test(part)) return null;
      out.push(parseInt(part, 16));
    }
  }
  return out;
}

export function parseIpv6(ip: string): bigint | null {
  if (!ip.includes(':')) return null;

  // Reject triple colons or multiple "::" compressions
  if (ip.includes(':::')) return null;
  const doubleColonParts = ip.split('::');
  if (doubleColonParts.length > 2) return null;

  let hextets: number[];
  if (doubleColonParts.length === 2) {
    const [leftRaw, rightRaw] = doubleColonParts;
    if (leftRaw.startsWith(':') || leftRaw.endsWith(':')) return null;
    if (rightRaw.startsWith(':') || rightRaw.endsWith(':')) return null;

    const left = leftRaw ? expandIpv6Side(leftRaw.split(':')) : [];
    const right = rightRaw ? expandIpv6Side(rightRaw.split(':')) : [];
    if (!left || !right) return null;

    // Embedded IPv4 cannot appear on the left of "::"
    if (leftRaw.includes('.')) return null;

    const missing = 8 - (left.length + right.length);
    if (missing < 1) return null;
    hextets = [...left, ...new Array<number>(missing).fill(0), ...right];
  } else {
    const expanded = expandIpv6Side(ip.split(':'));
    if (!expanded || expanded.length !== 8) return null;
    hextets = expanded;
  }

  let result = 0n;
  for (const h of hextets) {
    result = (result << 16n) | BigInt(h);
  }
  return result;
}

function extractIpv4OrMapped(ip: string): number | null {
  const direct = parseIpv4(ip);
  if (direct !== null) return direct;

  const v6 = parseIpv6(ip);
  if (v6 !== null && (v6 >> 32n) === 0xffffn) {
    return Number(v6 & 0xffffffffn);
  }
  return null;
}

export function matchesCidr(ip: string, cidr: string): boolean {
  const trimmedCidr = cidr.trim();
  if (!trimmedCidr) return false;

  const slashIdx = trimmedCidr.indexOf('/');
  const netStr = slashIdx === -1 ? trimmedCidr : trimmedCidr.slice(0, slashIdx);
  const prefixStr = slashIdx === -1 ? null : trimmedCidr.slice(slashIdx + 1);

  const netV4 = parseIpv4(netStr);
  if (netV4 !== null) {
    const prefix = prefixStr === null ? 32 : Number(prefixStr);
    if (
      (prefixStr !== null && !/^\d+$/.test(prefixStr)) ||
      !Number.isInteger(prefix) ||
      prefix < 0 ||
      prefix > 32
    ) {
      return false;
    }
    const ipV4 = extractIpv4OrMapped(ip);
    if (ipV4 === null) return false;
    if (prefix === 0) return true;
    const mask = (0xffffffff << (32 - prefix)) >>> 0;
    return ((ipV4 & mask) >>> 0) === ((netV4 & mask) >>> 0);
  }

  const netV6 = parseIpv6(netStr);
  if (netV6 !== null) {
    const prefix = prefixStr === null ? 128 : Number(prefixStr);
    if (
      (prefixStr !== null && !/^\d+$/.test(prefixStr)) ||
      !Number.isInteger(prefix) ||
      prefix < 0 ||
      prefix > 128
    ) {
      return false;
    }
    const ipV6 = parseIpv6(ip);
    if (ipV6 === null) return false;
    if (prefix === 0) return true;
    const shift = BigInt(128 - prefix);
    return (ipV6 >> shift) === (netV6 >> shift);
  }

  return false;
}

export function isHacettepeIp(
  ip: string | null,
  extraCidrs: readonly string[] = []
): boolean {
  if (!ip) return false;
  const normalized = normalizeIpString(ip);
  if (!normalized) return false;

  for (const cidr of HACETTEPE_IP_CIDRS) {
    if (matchesCidr(normalized, cidr)) return true;
  }
  for (const cidr of extraCidrs) {
    if (matchesCidr(normalized, cidr)) return true;
  }
  return false;
}

function isRequestEligibleForSurvey(req: SurveyRequest): boolean {
  const allowAll = getEnv('SURVEY_ALLOW_ALL_IPS');
  if (allowAll && allowAll.toLowerCase() === 'true') {
    return true;
  }

  const extraRaw = getEnv('SURVEY_EXTRA_ALLOWED_CIDRS');
  const extraCidrs = extraRaw
    ? extraRaw
        .split(',')
        .map((c) => c.trim())
        .filter((c) => c.length > 0)
    : [];

  const clientIp = extractClientIp(req);
  return isHacettepeIp(clientIp, extraCidrs);
}

interface OriginCheckResult {
  originPresent: boolean;
  originAllowed: boolean;
  normalizedOrigin: string | null;
}

function setSecurityAndCorsHeaders(
  req: SurveyRequest,
  res: SurveyResponse
): OriginCheckResult {
  res.setHeader('Vary', 'Origin');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Referrer-Policy', 'no-referrer');

  const rawOrigin = getHeaderValue(req.headers, 'origin');
  if (!rawOrigin) {
    return {
      originPresent: false,
      originAllowed: true,
      normalizedOrigin: null,
    };
  }

  const normalizedOrigin = normalizeOrigin(rawOrigin);
  if (normalizedOrigin && isOriginAllowed(normalizedOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', normalizedOrigin);
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    return {
      originPresent: true,
      originAllowed: true,
      normalizedOrigin,
    };
  }

  return {
    originPresent: true,
    originAllowed: false,
    normalizedOrigin: null,
  };
}

function isJsonContentType(req: SurveyRequest): boolean {
  const raw = getHeaderValue(req.headers, 'content-type');
  if (!raw) return false;
  const mediaType = raw.split(';')[0]?.trim().toLowerCase();
  return mediaType === 'application/json';
}

function sendJson(
  res: SurveyResponse,
  statusCode: number,
  payload: Record<string, unknown>
): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

function toBase64Utf8(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64');
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Normalizes monthly TRY amounts into percentage shares rounded to 1 decimal
 * place (0.1% steps) summing to exact 100.0%. Coarser 1-decimal precision
 * prevents reconstructing exact TL amounts while preserving index weight fidelity.
 */
function normalizeShares(
  amounts: Record<SurveyGroupKey, number>,
  totalTry: number
): Record<SurveyGroupKey, number> {
  const shares = {} as Record<SurveyGroupKey, number>;
  let sumTenths = 0;
  let largestKey: SurveyGroupKey = SURVEY_GROUPS[0];
  let largestVal = -1;

  for (const key of SURVEY_GROUPS) {
    const tenths = Math.round(((amounts[key] / totalTry) * 100) * 10);
    shares[key] = tenths / 10;
    sumTenths += tenths;
    if (amounts[key] > largestVal) {
      largestVal = amounts[key];
      largestKey = key;
    }
  }

  const residualTenths = 1000 - sumTenths;
  if (residualTenths !== 0) {
    const adjustedTenths = Math.round(shares[largestKey] * 10) + residualTenths;
    shares[largestKey] = adjustedTenths / 10;
  }

  return shares;
}

function abortRequestStream(req: SurveyRequest): void {
  try {
    req.pause?.();
  } catch {
    // Best-effort pause
  }
  try {
    req.destroy?.();
  } catch {
    // Best-effort destroy
  }
}

type ParseBodyResult =
  | { ok: true; data: Record<string, unknown> }
  | {
      ok: false;
      statusCode: 400 | 413;
      code: 'INVALID_JSON' | 'PAYLOAD_TOO_LARGE';
      error: string;
    };

async function parseRequestBody(req: SurveyRequest): Promise<ParseBodyResult> {
  const contentLengthRaw = getHeaderValue(req.headers, 'content-length');
  if (contentLengthRaw !== undefined && /^\d+$/.test(contentLengthRaw)) {
    const declaredBytes = Number.parseInt(contentLengthRaw, 10);
    if (Number.isFinite(declaredBytes) && declaredBytes > MAX_BODY_BYTES) {
      abortRequestStream(req);
      return {
        ok: false,
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'İstek boyutu izin verilen sınırı aşıyor.',
      };
    }
  }

  let raw: unknown = req.body;

  if (raw === undefined && typeof req.on === 'function') {
    try {
      raw = await new Promise<string>((resolve, reject) => {
        const chunks: Buffer[] = [];
        let totalBytes = 0;
        let settled = false;

        req.on?.('data', (chunk: unknown) => {
          if (settled) return;
          let buf: Buffer;
          if (Buffer.isBuffer(chunk)) {
            buf = chunk;
          } else if (chunk instanceof Uint8Array) {
            buf = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
          } else if (typeof chunk === 'string') {
            buf = Buffer.from(chunk, 'utf8');
          } else {
            buf = Buffer.from(String(chunk), 'utf8');
          }

          totalBytes += buf.byteLength;
          if (totalBytes > MAX_BODY_BYTES) {
            settled = true;
            abortRequestStream(req);
            reject(new Error('BODY_TOO_LARGE'));
            return;
          }
          chunks.push(buf);
        });
        req.on?.('end', () => {
          if (!settled) {
            settled = true;
            resolve(Buffer.concat(chunks, totalBytes).toString('utf8'));
          }
        });
        req.on?.('error', (err: unknown) => {
          if (!settled) {
            settled = true;
            reject(err);
          }
        });
      });
    } catch (err) {
      if (err instanceof Error && err.message === 'BODY_TOO_LARGE') {
        return {
          ok: false,
          statusCode: 413,
          code: 'PAYLOAD_TOO_LARGE',
          error: 'İstek boyutu izin verilen sınırı aşıyor.',
        };
      }
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_JSON',
        error: 'İstek gövdesi okunamadı.',
      };
    }
  }

  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) {
    if (raw.byteLength > MAX_BODY_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'İstek boyutu izin verilen sınırı aşıyor.',
      };
    }
    raw = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength).toString('utf8');
  }

  if (typeof raw === 'string') {
    if (Buffer.byteLength(raw, 'utf8') > MAX_BODY_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'İstek boyutu izin verilen sınırı aşıyor.',
      };
    }
    try {
      raw = JSON.parse(raw);
    } catch {
      return {
        ok: false,
        statusCode: 400,
        code: 'INVALID_JSON',
        error: 'Geçersiz JSON formatı.',
      };
    }
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_JSON',
      error: 'JSON nesnesi bekleniyordu.',
    };
  }

  // Also guard against oversized pre-parsed req.body objects
  try {
    if (Buffer.byteLength(JSON.stringify(raw), 'utf8') > MAX_BODY_BYTES) {
      return {
        ok: false,
        statusCode: 413,
        code: 'PAYLOAD_TOO_LARGE',
        error: 'İstek boyutu izin verilen sınırı aşıyor.',
      };
    }
  } catch {
    return {
      ok: false,
      statusCode: 400,
      code: 'INVALID_JSON',
      error: 'Geçersiz JSON formatı.',
    };
  }

  return { ok: true, data: raw as Record<string, unknown> };
}

function parseOptionalDemographic(
  value: unknown,
  allowed: Set<string>,
  label: string
): { ok: true; value: string | null } | { ok: false; error: string } {
  if (value === undefined || value === null || value === '') {
    return { ok: true, value: null };
  }
  if (typeof value !== 'string' || !allowed.has(value)) {
    return { ok: false, error: `Geçersiz ${label} değeri.` };
  }
  return { ok: true, value };
}

export default async function handler(
  req: SurveyRequest,
  res: SurveyResponse
): Promise<void> {
  const originCheck = setSecurityAndCorsHeaders(req, res);
  const method = (req.method ?? 'GET').toUpperCase();

  if (method === 'OPTIONS') {
    if (originCheck.originPresent && !originCheck.originAllowed) {
      sendJson(res, 403, {
        ok: false,
        code: 'FORBIDDEN_ORIGIN',
        message: 'Bu kaynaktan yapılan istekler kabul edilmemektedir.',
      });
      return;
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '600');
    res.statusCode = 204;
    res.end();
    return;
  }

  if (method === 'GET') {
    const secFetchSite = getHeaderValue(req.headers, 'sec-fetch-site')?.toLowerCase();
    const isCrossOriginFetch =
      (originCheck.originPresent && !originCheck.originAllowed) ||
      (secFetchSite !== undefined &&
        secFetchSite !== 'same-origin' &&
        secFetchSite !== 'none');

    if (isCrossOriginFetch) {
      sendJson(res, 403, {
        ok: false,
        code: 'FORBIDDEN_ORIGIN',
        message: 'Çapraz kaynaklı (cross-origin) erişim izni bulunmamaktadır.',
      });
      return;
    }

    sendJson(res, 200, {
      ok: true,
      eligible: isRequestEligibleForSurvey(req),
    });
    return;
  }

  if (method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, OPTIONS');
    sendJson(res, 405, {
      ok: false,
      code: 'METHOD_NOT_ALLOWED',
      message: 'Yalnızca GET ve POST istekleri kabul edilir.',
    });
    return;
  }

  // Enforce strict Origin & Sec-Fetch-Site checks on POST to block CSRF/campus-IP bypass
  const secFetchSite = getHeaderValue(req.headers, 'sec-fetch-site')?.toLowerCase();
  if (
    !originCheck.originPresent ||
    !originCheck.originAllowed ||
    (secFetchSite !== undefined && secFetchSite !== 'same-origin')
  ) {
    sendJson(res, 403, {
      ok: false,
      code: 'FORBIDDEN_ORIGIN',
      message: 'Yalnızca aynı kaynaktan (same-origin) gönderilen anket istekleri kabul edilir.',
    });
    return;
  }

  // Require application/json to block simple-request CSRF payloads (e.g. text/plain)
  if (!isJsonContentType(req)) {
    sendJson(res, 415, {
      ok: false,
      code: 'UNSUPPORTED_MEDIA_TYPE',
      message: 'İstek Content-Type başlığı application/json olmalıdır.',
    });
    return;
  }

  if (!isRequestEligibleForSurvey(req)) {
    sendJson(res, 403, {
      ok: false,
      code: 'CAMPUS_NETWORK_REQUIRED',
      message:
        'Anket yalnızca Hacettepe Üniversitesi ağı (kampüs IP aralığı) üzerinden erişilebilir.',
    });
    return;
  }

  // Privacy-preserving burst/rate limiting using ephemeral daily HMAC-SHA256(salt, ip)
  const now = new Date();
  const rateLimitMax = parsePositiveIntEnv(
    'SURVEY_RATE_LIMIT_MAX',
    DEFAULT_RATE_LIMIT_MAX
  );
  const rateLimitWindowMs = parsePositiveIntEnv(
    'SURVEY_RATE_LIMIT_WINDOW_MS',
    DEFAULT_RATE_LIMIT_WINDOW_MS
  );
  const rateLimitKey = hashClientIpForRateLimit(
    extractClientIp(req) ?? 'anonymous',
    now
  );
  const rateLimitResult = await activeRateLimitStore.consume(
    rateLimitKey,
    rateLimitMax,
    rateLimitWindowMs,
    now.getTime()
  );
  if (!rateLimitResult.allowed) {
    res.setHeader('Retry-After', String(rateLimitResult.retryAfterSeconds));
    sendJson(res, 429, {
      ok: false,
      code: 'RATE_LIMITED',
      message:
        'Kısa süre içinde çok fazla anket isteği gönderildi. Lütfen biraz sonra tekrar deneyin.',
    });
    return;
  }

  const parsed = await parseRequestBody(req);
  if (!parsed.ok) {
    sendJson(res, parsed.statusCode, {
      ok: false,
      code: parsed.code,
      message: parsed.error,
    });
    return;
  }

  const body = parsed.data;

  // Honeypot field: silently succeed without writing to storage
  if (
    body.website !== undefined &&
    body.website !== null &&
    String(body.website).trim().length > 0
  ) {
    sendJson(res, 200, { ok: true });
    return;
  }

  // Explicit anonymous academic/open-data consent is mandatory
  if (body.consent !== true) {
    sendJson(res, 400, {
      ok: false,
      code: 'CONSENT_REQUIRED',
      message: 'Anonim açık veri paylaşımı onayı gereklidir.',
    });
    return;
  }

  // Optional idempotency request_id (RFC 4122/9562 UUID)
  let clientRequestId: string | null = null;
  if (body.request_id !== undefined && body.request_id !== null && body.request_id !== '') {
    if (typeof body.request_id !== 'string' || !UUID_RE.test(body.request_id.trim())) {
      sendJson(res, 400, {
        ok: false,
        code: 'INVALID_REQUEST_ID',
        message: 'Geçersiz request_id biçimi. Geçerli bir UUID gönderilmelidir.',
      });
      return;
    }
    clientRequestId = body.request_id.trim().toLowerCase();
  }

  // Validate optional client-supplied total_try in memory only (never persisted)
  if (body.total_try !== undefined && body.total_try !== null) {
    if (
      typeof body.total_try !== 'number' ||
      !Number.isFinite(body.total_try) ||
      body.total_try < MIN_TOTAL_TRY ||
      body.total_try > MAX_TOTAL_TRY
    ) {
      sendJson(res, 400, {
        ok: false,
        code: 'TOTAL_OUT_OF_RANGE',
        message: `Toplam aylık harcama ${MIN_TOTAL_TRY.toLocaleString('tr-TR')} TL ile ${MAX_TOTAL_TRY.toLocaleString('tr-TR')} TL arasında olmalıdır.`,
      });
      return;
    }
  }

  // Validate 9 expenditure group monthly TRY amounts in memory only
  const rawAmounts = body.amounts;
  if (!rawAmounts || typeof rawAmounts !== 'object' || Array.isArray(rawAmounts)) {
    sendJson(res, 400, {
      ok: false,
      code: 'INVALID_AMOUNTS',
      message: '9 harcama grubu için aylık TL tutarları gönderilmelidir.',
    });
    return;
  }

  const amountsObj = rawAmounts as Record<string, unknown>;
  const amounts = {} as Record<SurveyGroupKey, number>;
  let activeGroups = 0;
  let totalTry = 0;

  for (const key of SURVEY_GROUPS) {
    const val = amountsObj[key];
    if (typeof val !== 'number' || !Number.isFinite(val) || val < 0) {
      sendJson(res, 400, {
        ok: false,
        code: 'INVALID_AMOUNT_VALUE',
        message: `"${key}" grubu için negatif olmayan geçerli bir TL tutarı girilmelidir.`,
      });
      return;
    }
    const cleanVal = round2(val);
    amounts[key] = cleanVal;
    if (cleanVal > 0) {
      activeGroups += 1;
    }
    totalTry += cleanVal;
  }

  totalTry = round2(totalTry);

  if (activeGroups < MIN_ACTIVE_GROUPS) {
    sendJson(res, 400, {
      ok: false,
      code: 'MIN_GROUPS_REQUIRED',
      message: `En az ${MIN_ACTIVE_GROUPS} farklı harcama grubunda 0 TL'den büyük tutar girilmelidir.`,
    });
    return;
  }

  if (totalTry < MIN_TOTAL_TRY || totalTry > MAX_TOTAL_TRY) {
    sendJson(res, 400, {
      ok: false,
      code: 'TOTAL_OUT_OF_RANGE',
      message: `Toplam aylık harcama ${MIN_TOTAL_TRY.toLocaleString('tr-TR')} TL ile ${MAX_TOTAL_TRY.toLocaleString('tr-TR')} TL arasında olmalıdır.`,
    });
    return;
  }

  const shares = normalizeShares(amounts, totalTry);
  const activeShareGroups = SURVEY_GROUPS.filter((key) => shares[key] > 0).length;
  if (activeShareGroups < MIN_ACTIVE_GROUPS) {
    sendJson(res, 400, {
      ok: false,
      code: 'MIN_GROUPS_REQUIRED',
      message: `En az ${MIN_ACTIVE_GROUPS} farklı harcama grubunun sepet payı %0,1 veya üzerinde olmalıdır.`,
    });
    return;
  }

  // Validate optional anonymous demographics (support nested `demographics` or top-level keys)
  const demoSource =
    body.demographics &&
    typeof body.demographics === 'object' &&
    !Array.isArray(body.demographics)
      ? (body.demographics as Record<string, unknown>)
      : body;

  const campusRes = parseOptionalDemographic(demoSource.campus, ALLOWED_CAMPUS, 'kampüs');
  if (!campusRes.ok) {
    sendJson(res, 400, { ok: false, code: 'INVALID_DEMOGRAPHIC', message: campusRes.error });
    return;
  }
  const housingRes = parseOptionalDemographic(demoSource.housing, ALLOWED_HOUSING, 'barınma');
  if (!housingRes.ok) {
    sendJson(res, 400, { ok: false, code: 'INVALID_DEMOGRAPHIC', message: housingRes.error });
    return;
  }
  const degreeRes = parseOptionalDemographic(demoSource.degree, ALLOWED_DEGREE, 'eğitim düzeyi');
  if (!degreeRes.ok) {
    sendJson(res, 400, { ok: false, code: 'INVALID_DEMOGRAPHIC', message: degreeRes.error });
    return;
  }
  const gradeRes = parseOptionalDemographic(demoSource.grade, ALLOWED_GRADE, 'sınıf');
  if (!gradeRes.ok) {
    sendJson(res, 400, { ok: false, code: 'INVALID_DEMOGRAPHIC', message: gradeRes.error });
    return;
  }

  // Check GitHub storage configuration before generating commit
  const githubToken = getEnv('GITHUB_SURVEY_TOKEN');
  if (!githubToken) {
    sendJson(res, 503, {
      ok: false,
      code: 'STORAGE_NOT_CONFIGURED',
      message:
        'Anket kayıt servisi şu anda geçici olarak kullanılamıyor. Lütfen daha sonra tekrar deneyin.',
    });
    return;
  }

  const githubRepo = getEnv('GITHUB_REPO') ?? DEFAULT_GITHUB_REPO;
  if (!REPO_PATTERN.test(githubRepo)) {
    sendJson(res, 503, {
      ok: false,
      code: 'STORAGE_NOT_CONFIGURED',
      message: 'Anket depo yapılandırması geçersiz.',
    });
    return;
  }
  const githubBranch = getEnv('GITHUB_BRANCH') ?? DEFAULT_GITHUB_BRANCH;

  const yearMonth = now.toISOString().slice(0, 7);
  // Truncate timestamp to UTC hour for privacy (prevents exact-second timing correlation)
  const submittedAt = `${now.toISOString().slice(0, 13)}:00:00Z`;
  const id = clientRequestId ?? crypto.randomUUID();
  const hasClientRequestId = clientRequestId !== null;
  const shortId = id.slice(0, 8);

  // Privacy-minimized stored payload (Issue #4): total_try and raw TL amounts are NEVER persisted
  const record: StoredSurveyResponse = {
    schema_version: 1,
    id,
    submitted_at: submittedAt,
    shares,
    demographics: {
      campus: campusRes.value,
      housing: housingRes.value,
      degree: degreeRes.value,
      grade: gradeRes.value,
    },
  };

  const commitIdentity = {
    name: getEnv('GITHUB_COMMIT_AUTHOR_NAME') ?? DEFAULT_COMMIT_AUTHOR_NAME,
    email: getEnv('GITHUB_COMMIT_AUTHOR_EMAIL') ?? DEFAULT_COMMIT_AUTHOR_EMAIL,
    date: submittedAt,
  };

  const filePath = `data/survey/responses/${yearMonth}/${id}.json`;
  const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/${filePath}`;
  const serialized = `${JSON.stringify(record, null, 2)}\n`;
  const ghHeaders: Record<string, string> = {
    Authorization: `Bearer ${githubToken}`,
    Accept: 'application/vnd.github+json',
    'Content-Type': 'application/json',
    'User-Agent': 'hacettepe-price-index-survey',
    'X-GitHub-Api-Version': '2022-11-28',
  };
  const ghBody = JSON.stringify({
    message: `chore(survey): add anonymous response ${shortId}`,
    content: toBase64Utf8(serialized),
    branch: githubBranch,
    author: commitIdentity,
    committer: commitIdentity,
  });

  let stored = false;
  let idempotentHit = false;
  let lastFailureWasNetwork = false;

  for (let attempt = 1; attempt <= GITHUB_MAX_ATTEMPTS; attempt += 1) {
    try {
      const ghRes = await fetch(apiUrl, {
        method: 'PUT',
        headers: ghHeaders,
        body: ghBody,
        signal: AbortSignal.timeout(GITHUB_FETCH_TIMEOUT_MS),
      });

      if (ghRes.ok) {
        stored = true;
        break;
      }

      const errorBody = await safeReadResponseSnippet(ghRes);

      // Idempotent retry handling: if the same request_id was already committed
      // (GitHub returns 422 missing sha or 409 conflict), verify file existence and
      // treat as idempotent 201 success.
      if (hasClientRequestId && (ghRes.status === 422 || ghRes.status === 409)) {
        const exists = await verifyGitHubFileExists(apiUrl, githubBranch, ghHeaders, filePath);
        if (exists) {
          stored = true;
          idempotentHit = true;
          break;
        }
        // 409 without existing file can be a transient branch-head race; retry if attempts remain
        if (ghRes.status === 409 && attempt < GITHUB_MAX_ATTEMPTS) {
          logGitHubStorageError({
            attempt,
            max_attempts: GITHUB_MAX_ATTEMPTS,
            status: ghRes.status,
            retryable: true,
            file_path: filePath,
            error_body: errorBody,
          });
          await sleep(computeGitHubRetryDelayMs(attempt, ghRes.headers));
          continue;
        }
      }

      const retryable = isRetryableGitHubStatus(ghRes.status);
      logGitHubStorageError({
        attempt,
        max_attempts: GITHUB_MAX_ATTEMPTS,
        status: ghRes.status,
        retryable,
        file_path: filePath,
        error_body: errorBody,
      });
      lastFailureWasNetwork = false;

      if (retryable && attempt < GITHUB_MAX_ATTEMPTS) {
        await sleep(computeGitHubRetryDelayMs(attempt, ghRes.headers));
        continue;
      }
      break;
    } catch (err) {
      lastFailureWasNetwork = true;
      logGitHubStorageError({
        attempt,
        max_attempts: GITHUB_MAX_ATTEMPTS,
        status: null,
        retryable: attempt < GITHUB_MAX_ATTEMPTS,
        file_path: filePath,
        error_name: err instanceof Error ? err.name : 'UnknownError',
        error_message: err instanceof Error ? err.message : String(err),
      });
      if (attempt < GITHUB_MAX_ATTEMPTS) {
        await sleep(computeGitHubRetryDelayMs(attempt, null));
        continue;
      }
      break;
    }
  }

  if (!stored) {
    sendJson(res, 502, {
      ok: false,
      code: 'STORAGE_WRITE_FAILED',
      message: lastFailureWasNetwork
        ? 'Kayıt servisine bağlanırken geçici bir sorun oluştu. Lütfen biraz sonra tekrar deneyin.'
        : 'Yanıtınız şu anda kaydedilemedi. Lütfen birkaç dakika sonra tekrar deneyin.',
    });
    return;
  }

  sendJson(res, 201, {
    ok: true,
    id,
    submitted_at: submittedAt,
    shares,
    ...(idempotentHit ? { idempotent: true } : {}),
  });
}
