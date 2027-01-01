import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, {
  DEFAULT_ALLOWED_ORIGINS,
  DEFAULT_COMMIT_AUTHOR_EMAIL,
  DEFAULT_COMMIT_AUTHOR_NAME,
  extractClientIp,
  getAllowedOrigins,
  GITHUB_MAX_ATTEMPTS,
  HACETTEPE_IP_CIDRS,
  hashClientIpForRateLimit,
  isHacettepeIp,
  isOriginAllowed,
  matchesCidr,
  normalizeIpString,
  normalizeOrigin,
  parseIpv4,
  parseIpv6,
  resetRateLimitStore,
  setRateLimitStore,
  type RateLimitStore,
  type SurveyRequest,
  type SurveyResponse,
} from '../api/survey';

const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');

function createMockRes() {
  const headers: Record<string, string> = {};
  let body = '';
  const res: SurveyResponse = {
    statusCode: 200,
    setHeader(name: string, value: string) {
      headers[name.toLowerCase()] = value;
    },
    end(chunk?: string) {
      if (chunk !== undefined) body += chunk;
    },
  };
  return {
    res,
    headers,
    getJson: () => (body ? (JSON.parse(body) as Record<string, unknown>) : null),
    getBody: () => body,
  };
}

const CAMPUS_IP = '193.140.225.44';
const PROD_ORIGIN = 'https://hacettepe-price-index.vercel.app';
const UUID_V4_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function createValidAmounts(
  overrides: Partial<Record<string, unknown>> = {}
): Record<string, unknown> {
  return {
    gida: 3000,
    ulastirma: 1500,
    barinma: 4500,
    yemekhane_kafe: 1000,
    giyim: 0,
    spor_kultur: 0,
    iletisim: 0,
    alkol_tutun: 0,
    egitim: 0,
    ...overrides,
  };
}

function createValidPayload(
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    consent: true,
    amounts: createValidAmounts(),
    ...overrides,
  };
}

function createPostReq(
  body: unknown,
  headers: Record<string, string | string[] | undefined> = {}
): SurveyRequest {
  return {
    method: 'POST',
    headers: {
      origin: PROD_ORIGIN,
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      'x-vercel-forwarded-for': CAMPUS_IP,
      ...headers,
    },
    body,
  };
}

function createStreamPostReq(
  chunks: Array<string | Uint8Array>,
  options: {
    headers?: Record<string, string | string[] | undefined>;
    error?: Error;
    onPause?: () => void;
    onDestroy?: () => void;
  } = {}
): SurveyRequest {
  const emitter = new EventEmitter();
  let scheduled = false;
  let destroyed = false;

  const scheduleEmit = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      for (const chunk of chunks) {
        if (destroyed) return;
        emitter.emit('data', chunk);
      }
      if (destroyed) return;
      if (options.error) {
        emitter.emit('error', options.error);
      } else {
        emitter.emit('end');
      }
    });
  };

  return {
    method: 'POST',
    headers: {
      origin: PROD_ORIGIN,
      'sec-fetch-site': 'same-origin',
      'content-type': 'application/json',
      'x-vercel-forwarded-for': CAMPUS_IP,
      ...options.headers,
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      emitter.on(event, listener);
      scheduleEmit();
    },
    pause() {
      options.onPause?.();
    },
    destroy() {
      destroyed = true;
      options.onDestroy?.();
    },
  };
}

function createGitHubSuccessFetchMock() {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 201,
    json: async () => ({ content: { sha: 'abc123' } }),
  });
}

function sumSharesInTenths(shares: Record<string, number>): number {
  return Object.values(shares).reduce((acc, value) => acc + Math.round(value * 10), 0);
}

const ENV_KEYS = [
  'SURVEY_ALLOW_ALL_IPS',
  'SURVEY_EXTRA_ALLOWED_CIDRS',
  'SURVEY_ALLOWED_ORIGINS',
  'SURVEY_DEV_MODE',
  'SURVEY_RATE_LIMIT_MAX',
  'SURVEY_RATE_LIMIT_WINDOW_MS',
  'SURVEY_RATE_LIMIT_SALT',
  'GITHUB_SURVEY_TOKEN',
  'GITHUB_REPO',
  'GITHUB_BRANCH',
  'GITHUB_COMMIT_AUTHOR_NAME',
  'GITHUB_COMMIT_AUTHOR_EMAIL',
  'VERCEL',
  'VERCEL_ENV',
  'VERCEL_URL',
  'VERCEL_BRANCH_URL',
  'NODE_ENV',
] as const;

function captureEnv(): Record<string, string | undefined> {
  const snapshot: Record<string, string | undefined> = {};
  for (const key of ENV_KEYS) {
    snapshot[key] = process.env[key];
  }
  return snapshot;
}

function restoreEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of ENV_KEYS) {
    const val = snapshot[key];
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
}

describe('Hacettepe IP range, CIDR matching & hardened IP extraction (api/survey.ts)', () => {
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = captureEnv();
    resetRateLimitStore();
  });

  afterEach(() => {
    restoreEnv(savedEnv);
    resetRateLimitStore();
    setRateLimitStore(null);
  });

  it('includes all official AS24922 IPv4 and IPv6 blocks', () => {
    expect(HACETTEPE_IP_CIDRS).toContain('193.140.216.0/21');
    expect(HACETTEPE_IP_CIDRS).toContain('193.140.224.0/20');
    expect(HACETTEPE_IP_CIDRS).toContain('194.27.160.0/21');
    expect(HACETTEPE_IP_CIDRS).toContain('2001:a98:70::/48');
  });

  it('accepts boundary IPs inside Hacettepe IPv4 ranges and rejects adjacent non-Hacettepe IPs', () => {
    // 193.140.216.0/21 => 193.140.216.0 – 193.140.223.255
    expect(isHacettepeIp('193.140.215.255')).toBe(false);
    expect(isHacettepeIp('193.140.216.0')).toBe(true);
    expect(isHacettepeIp('193.140.220.42')).toBe(true);
    expect(isHacettepeIp('193.140.223.255')).toBe(true);

    // 193.140.224.0/20 => 193.140.224.0 – 193.140.239.255
    expect(isHacettepeIp('193.140.224.0')).toBe(true);
    expect(isHacettepeIp('193.140.230.10')).toBe(true);
    expect(isHacettepeIp('193.140.239.255')).toBe(true);
    expect(isHacettepeIp('193.140.240.0')).toBe(false);

    // 194.27.160.0/21 => 194.27.160.0 – 194.27.167.255
    expect(isHacettepeIp('194.27.159.255')).toBe(false);
    expect(isHacettepeIp('194.27.160.0')).toBe(true);
    expect(isHacettepeIp('194.27.164.128')).toBe(true);
    expect(isHacettepeIp('194.27.167.255')).toBe(true);
    expect(isHacettepeIp('194.27.168.0')).toBe(false);

    // Common non-campus public & private IPs
    expect(isHacettepeIp('8.8.8.8')).toBe(false);
    expect(isHacettepeIp('88.241.10.20')).toBe(false);
    expect(isHacettepeIp('127.0.0.1')).toBe(false);
    expect(isHacettepeIp('192.168.1.1')).toBe(false);
    expect(isHacettepeIp('')).toBe(false);
    expect(isHacettepeIp(null)).toBe(false);
  });

  it('handles Hacettepe IPv6 and IPv4-mapped IPv6 addresses', () => {
    expect(isHacettepeIp('2001:a98:70::1')).toBe(true);
    expect(isHacettepeIp('2001:0a98:0070:ffff:ffff:ffff:ffff:ffff')).toBe(true);
    expect(isHacettepeIp('2001:a98:71::1')).toBe(false);
    expect(isHacettepeIp('2001:a98:6f:ffff::1')).toBe(false);
    expect(isHacettepeIp('::1')).toBe(false);

    // IPv4-mapped IPv6
    expect(isHacettepeIp('::ffff:193.140.224.15')).toBe(true);
    expect(isHacettepeIp('::ffff:194.27.165.1')).toBe(true);
    expect(isHacettepeIp('::ffff:8.8.8.8')).toBe(false);
    // Hex form of ::ffff:193.140.224.15 (c18c:e00f)
    expect(isHacettepeIp('::ffff:c18c:e00f')).toBe(true);
  });

  it('parses rightmost IP in comma-separated proxy chains and normalizes ports/IPv6 zones safely', () => {
    // Rightmost entry prevents client-side left-spoofing of campus IPs
    expect(normalizeIpString('193.140.224.10, 88.241.10.20')).toBe('88.241.10.20');
    expect(normalizeIpString('88.241.10.20, 193.140.224.10')).toBe('193.140.224.10');
    expect(normalizeIpString('193.140.224.10, , ')).toBe('193.140.224.10');
    expect(normalizeIpString('193.140.224.10:54321')).toBe('193.140.224.10');
    expect(normalizeIpString('[2001:a98:70::1]:443')).toBe('2001:a98:70::1');
    expect(normalizeIpString('2001:a98:70::1%eth0')).toBe('2001:a98:70::1');

    expect(parseIpv4('193.140.224.01')).toBeNull();
    expect(parseIpv4('193.140.256.1')).toBeNull();
    expect(parseIpv4('not-an-ip')).toBeNull();
    expect(parseIpv6('2001::a98::1')).toBeNull();
    expect(parseIpv6(':::1')).toBeNull();
    expect(matchesCidr('193.140.224.1', '193.140.224.0/33')).toBe(false);
    expect(matchesCidr('193.140.224.1', '193.140.224.1')).toBe(true);
  });

  it('prefers trusted Vercel edge header and refuses spoofable fallback headers on Vercel/production', () => {
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';

    // Trusted x-vercel-forwarded-for always wins over x-forwarded-for
    expect(
      extractClientIp({
        headers: {
          'x-forwarded-for': '193.140.224.10',
          'x-vercel-forwarded-for': '88.241.10.20',
        },
      })
    ).toBe('88.241.10.20');

    // Rightmost entry in x-vercel-forwarded-for is used
    expect(
      extractClientIp({
        headers: {
          'x-vercel-forwarded-for': '193.140.224.10, 88.241.10.20',
        },
      })
    ).toBe('88.241.10.20');

    // On Vercel production, missing x-vercel-forwarded-for MUST NOT fall back to spoofable headers
    expect(
      extractClientIp({
        headers: {
          'x-forwarded-for': '193.140.224.10',
          'x-real-ip': '193.140.224.10',
        },
        socket: { remoteAddress: '193.140.224.10' },
      })
    ).toBeNull();

    // Non-Vercel production (NODE_ENV=production without SURVEY_DEV_MODE) also fails closed
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.SURVEY_DEV_MODE;
    process.env.NODE_ENV = 'production';
    expect(
      extractClientIp({
        headers: { 'x-forwarded-for': '193.140.224.10' },
      })
    ).toBeNull();

    // Explicit local dev mode allows fallback to x-real-ip / x-forwarded-for / socket
    process.env.SURVEY_DEV_MODE = 'true';
    expect(
      extractClientIp({
        headers: { 'x-real-ip': '193.140.224.10' },
      })
    ).toBe('193.140.224.10');
    expect(
      extractClientIp({
        headers: { 'x-forwarded-for': '88.241.10.20, 193.140.224.11' },
      })
    ).toBe('193.140.224.11');
  });

  it('GET /api/survey returns eligible=true/false for same-origin requests without leaking IP or wildcard CORS', async () => {
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;

    const campusMock = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: {
          'sec-fetch-site': 'same-origin',
          'x-vercel-forwarded-for': '193.140.225.44',
        },
      },
      campusMock.res
    );
    expect(campusMock.res.statusCode).toBe(200);
    expect(campusMock.getJson()).toEqual({ ok: true, eligible: true });
    expect(campusMock.getBody()).not.toContain('193.140.225.44');
    expect(campusMock.headers['cache-control']).toContain('no-store');
    expect(campusMock.headers['vary']).toBe('Origin');
    expect(campusMock.headers['cross-origin-resource-policy']).toBe('same-origin');
    expect(campusMock.headers['access-control-allow-origin']).toBeUndefined();

    const offCampusMock = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: {
          'sec-fetch-site': 'same-origin',
          'x-vercel-forwarded-for': '85.105.12.34',
        },
      },
      offCampusMock.res
    );
    expect(offCampusMock.res.statusCode).toBe(200);
    expect(offCampusMock.getJson()).toEqual({ ok: true, eligible: false });
    expect(offCampusMock.getBody()).not.toContain('85.105.12.34');
  });

  it('POST /api/survey rejects non-Hacettepe IPs with 403 CAMPUS_NETWORK_REQUIRED', async () => {
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;

    const mock = createMockRes();
    await handler(
      createPostReq(
        { consent: true, amounts: {} },
        { 'x-vercel-forwarded-for': '85.105.12.34' }
      ),
      mock.res
    );
    expect(mock.res.statusCode).toBe(403);
    expect(mock.getJson()?.code).toBe('CAMPUS_NETWORK_REQUIRED');
  });

  it('POST /api/survey allows Hacettepe IPs to reach normal payload validation', async () => {
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;

    const mock = createMockRes();
    await handler(
      createPostReq(
        { consent: false },
        { 'x-vercel-forwarded-for': '194.27.161.22' }
      ),
      mock.res
    );
    expect(mock.res.statusCode).toBe(400);
    expect(mock.getJson()?.code).toBe('CONSENT_REQUIRED');
  });

  it('supports optional SURVEY_EXTRA_ALLOWED_CIDRS and SURVEY_ALLOW_ALL_IPS env overrides', async () => {
    process.env.SURVEY_EXTRA_ALLOWED_CIDRS = '203.0.113.0/24, 198.51.100.7';
    const extraMock = createMockRes();
    await handler(
      { method: 'GET', headers: { 'x-vercel-forwarded-for': '198.51.100.7' } },
      extraMock.res
    );
    expect(extraMock.getJson()).toEqual({ ok: true, eligible: true });

    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;
    process.env.SURVEY_ALLOW_ALL_IPS = 'true';
    const allowAllMock = createMockRes();
    await handler(
      { method: 'GET', headers: { 'x-vercel-forwarded-for': '8.8.8.8' } },
      allowAllMock.res
    );
    expect(allowAllMock.getJson()).toEqual({ ok: true, eligible: true });
  });
});

describe('Security hardening: CORS, Origin/CSRF, Campus Oracle, Rate Limiting & vercel.json (Issues #1 & #10)', () => {
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = captureEnv();
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;
    delete process.env.SURVEY_ALLOWED_ORIGINS;
    delete process.env.SURVEY_DEV_MODE;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    delete process.env.VERCEL_URL;
    delete process.env.VERCEL_BRANCH_URL;
    process.env.GITHUB_SURVEY_TOKEN = 'test-survey-token-123';
    resetRateLimitStore();
    setRateLimitStore(null);
  });

  afterEach(() => {
    restoreEnv(savedEnv);
    resetRateLimitStore();
    setRateLimitStore(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  it('normalizes and allowlists strict production origins and gates VERCEL_URL/localhost to non-production modes', () => {
    expect(DEFAULT_ALLOWED_ORIGINS).toContain('https://hutufe.hasdemir.me');
    expect(DEFAULT_ALLOWED_ORIGINS).toContain(PROD_ORIGIN);
    expect(isOriginAllowed('https://hutufe.hasdemir.me')).toBe(true);
    expect(isOriginAllowed('https://hutufe.hasdemir.me.evil.com')).toBe(false);
    expect(normalizeOrigin('https://hacettepe-price-index.vercel.app/')).toBe(PROD_ORIGIN);
    expect(normalizeOrigin('null')).toBeNull();
    expect(normalizeOrigin('https://evil.example/path')).toBeNull();
    expect(normalizeOrigin('javascript:alert(1)')).toBeNull();

    // Production mode: VERCEL_URL and localhost are NOT allowed
    process.env.VERCEL = '1';
    process.env.VERCEL_ENV = 'production';
    process.env.VERCEL_URL = 'hacettepe-price-index-abc123.vercel.app';
    expect(isOriginAllowed(PROD_ORIGIN)).toBe(true);
    expect(isOriginAllowed('https://hacettepe-price-index-abc123.vercel.app')).toBe(false);
    expect(isOriginAllowed('http://localhost:5173')).toBe(false);
    expect(isOriginAllowed('https://evil.example')).toBe(false);

    // Custom SURVEY_ALLOWED_ORIGINS extends allowlist in production
    process.env.SURVEY_ALLOWED_ORIGINS = 'https://hutufe.org, https://beta.hutufe.org/';
    expect(isOriginAllowed('https://hutufe.org')).toBe(true);
    expect(isOriginAllowed('https://beta.hutufe.org')).toBe(true);

    // Preview mode allows VERCEL_URL but NOT localhost
    process.env.VERCEL_ENV = 'preview';
    expect(isOriginAllowed('https://hacettepe-price-index-abc123.vercel.app')).toBe(true);
    expect(isOriginAllowed('http://localhost:5173')).toBe(false);

    // Explicit local dev mode allows localhost
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
    process.env.SURVEY_DEV_MODE = 'true';
    expect(isOriginAllowed('http://localhost:5173')).toBe(true);
    expect(isOriginAllowed('http://127.0.0.1:4173')).toBe(true);
    expect(getAllowedOrigins().has('http://localhost:5173')).toBe(true);
  });

  it('blocks cross-origin GET /api/survey campus-presence oracle probes (Issue #10)', async () => {
    const evilOriginMock = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: {
          origin: 'https://evil-tracker.example',
          'x-vercel-forwarded-for': CAMPUS_IP,
        },
      },
      evilOriginMock.res
    );
    expect(evilOriginMock.res.statusCode).toBe(403);
    expect(evilOriginMock.getJson()?.code).toBe('FORBIDDEN_ORIGIN');
    expect(evilOriginMock.headers['access-control-allow-origin']).toBeUndefined();
    expect(evilOriginMock.headers['vary']).toBe('Origin');

    const crossSiteFetchMock = createMockRes();
    await handler(
      {
        method: 'GET',
        headers: {
          'sec-fetch-site': 'cross-site',
          'x-vercel-forwarded-for': CAMPUS_IP,
        },
      },
      crossSiteFetchMock.res
    );
    expect(crossSiteFetchMock.res.statusCode).toBe(403);
    expect(crossSiteFetchMock.getJson()?.code).toBe('FORBIDDEN_ORIGIN');
    expect(crossSiteFetchMock.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('blocks POST /api/survey with missing/disallowed Origin or non-same-origin Sec-Fetch-Site', async () => {
    const fetchMock = createGitHubSuccessFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const cases: Array<[string, Record<string, string | undefined>]> = [
      ['missing Origin header', { origin: undefined }],
      ['disallowed Origin', { origin: 'https://attacker.example' }],
      ['sandboxed null Origin', { origin: 'null' }],
      ['prefix-spoofed Origin', { origin: 'https://hacettepe-price-index.vercel.app.evil.com' }],
      ['cross-site Sec-Fetch-Site', { 'sec-fetch-site': 'cross-site' }],
      ['same-site Sec-Fetch-Site', { 'sec-fetch-site': 'same-site' }],
      ['none Sec-Fetch-Site', { 'sec-fetch-site': 'none' }],
    ];

    for (const [_label, overrideHeaders] of cases) {
      const mock = createMockRes();
      await handler(createPostReq(createValidPayload(), overrideHeaders), mock.res);
      expect(mock.res.statusCode).toBe(403);
      expect(mock.getJson()?.code).toBe('FORBIDDEN_ORIGIN');
      expect(mock.headers['access-control-allow-origin']).not.toBe('*');
    }

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('enforces Content-Type: application/json on POST /api/survey and rejects simple-request CSRF MIME types with 415', async () => {
    const fetchMock = createGitHubSuccessFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    for (const badContentType of [
      undefined,
      'text/plain',
      'text/plain; charset=utf-8',
      'application/x-www-form-urlencoded',
      'multipart/form-data; boundary=---abc',
    ]) {
      const mock = createMockRes();
      await handler(
        createPostReq(createValidPayload(), { 'content-type': badContentType }),
        mock.res
      );
      expect(mock.res.statusCode).toBe(415);
      expect(mock.getJson()?.code).toBe('UNSUPPORTED_MEDIA_TYPE');
    }

    expect(fetchMock).not.toHaveBeenCalled();

    // Valid application/json with charset parameter is accepted
    const validMock = createMockRes();
    await handler(
      createPostReq(createValidPayload(), {
        'content-type': 'application/json; charset=utf-8',
      }),
      validMock.res
    );
    expect(validMock.res.statusCode).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('enforces privacy-preserving HMAC-SHA256 rate limiting without storing raw IPs and supports daily salt rotation', async () => {
    vi.useFakeTimers();
    const day1 = new Date('2026-04-15T10:00:00.000Z');
    const day2 = new Date('2026-04-16T10:00:00.000Z');
    vi.setSystemTime(day1);

    const hashDay1A = hashClientIpForRateLimit(CAMPUS_IP, day1);
    const hashDay1B = hashClientIpForRateLimit(CAMPUS_IP, day1);
    const hashDay2 = hashClientIpForRateLimit(CAMPUS_IP, day2);
    expect(hashDay1A).toMatch(/^[0-9a-f]{64}$/);
    expect(hashDay1A).toBe(hashDay1B);
    expect(hashDay1A).not.toBe(hashDay2);
    expect(hashDay1A).not.toContain(CAMPUS_IP);

    process.env.SURVEY_RATE_LIMIT_MAX = '2';
    process.env.SURVEY_RATE_LIMIT_WINDOW_MS = '60000';

    const fetchMock = createGitHubSuccessFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    // 1st and 2nd requests succeed
    for (let i = 0; i < 2; i += 1) {
      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);
      expect(mock.res.statusCode).toBe(201);
    }

    // 3rd request from same IP within window is rate-limited with 429 & Retry-After
    const blockedMock = createMockRes();
    await handler(createPostReq(createValidPayload()), blockedMock.res);
    expect(blockedMock.res.statusCode).toBe(429);
    expect(blockedMock.getJson()?.code).toBe('RATE_LIMITED');
    expect(Number(blockedMock.headers['retry-after'])).toBeGreaterThanOrEqual(1);
    expect(blockedMock.getBody()).not.toContain(CAMPUS_IP);
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Different campus IP is unaffected
    const otherIpMock = createMockRes();
    await handler(
      createPostReq(createValidPayload(), {
        'x-vercel-forwarded-for': '193.140.225.99',
      }),
      otherIpMock.res
    );
    expect(otherIpMock.res.statusCode).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(3);

    // After window elapses, original IP is allowed again
    vi.advanceTimersByTime(61_000);
    const afterWindowMock = createMockRes();
    await handler(createPostReq(createValidPayload()), afterWindowMock.res);
    expect(afterWindowMock.res.statusCode).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it('supports plugging in an external async RateLimitStore (e.g. Upstash Redis / Vercel KV)', async () => {
    const observedKeys: string[] = [];
    const customStore: RateLimitStore = {
      async consume(hashedKey) {
        observedKeys.push(hashedKey);
        return { allowed: false, remaining: 0, retryAfterSeconds: 42 };
      },
    };
    setRateLimitStore(customStore);

    const fetchMock = createGitHubSuccessFetchMock();
    vi.stubGlobal('fetch', fetchMock);

    const mock = createMockRes();
    await handler(createPostReq(createValidPayload()), mock.res);

    expect(mock.res.statusCode).toBe(429);
    expect(mock.headers['retry-after']).toBe('42');
    expect(observedKeys).toHaveLength(1);
    expect(observedKeys[0]).toMatch(/^[0-9a-f]{64}$/);
    expect(observedKeys[0]).not.toContain(CAMPUS_IP);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('configures comprehensive HTTP security headers in vercel.json (Issue #10)', () => {
    const raw = readFileSync(resolve(REPO_ROOT, 'vercel.json'), 'utf8');
    const config = JSON.parse(raw) as {
      headers?: Array<{
        source: string;
        headers: Array<{ key: string; value: string }>;
      }>;
    };

    const globalRule = config.headers?.find((r) => r.source === '/(.*)');
    expect(globalRule).toBeDefined();
    const headerMap = Object.fromEntries(
      (globalRule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value])
    );

    expect(headerMap['content-security-policy']).toContain("default-src 'self'");
    expect(headerMap['content-security-policy']).toContain("script-src 'self'");
    expect(headerMap['content-security-policy']).toContain("style-src 'self' 'unsafe-inline'");
    expect(headerMap['content-security-policy']).toContain("font-src 'self'");
    expect(headerMap['content-security-policy']).toContain("connect-src 'self'");
    expect(headerMap['content-security-policy']).toContain("frame-ancestors 'none'");
    expect(headerMap['content-security-policy']).toContain("object-src 'none'");
    expect(headerMap['content-security-policy']).not.toContain('googleapis.com');
    expect(headerMap['strict-transport-security']).toContain('max-age=63072000');
    expect(headerMap['strict-transport-security']).toContain('includeSubDomains');
    expect(headerMap['x-content-type-options']).toBe('nosniff');
    expect(headerMap['x-frame-options']).toBe('DENY');
    expect(headerMap['referrer-policy']).toBe('strict-origin-when-cross-origin');
    expect(headerMap['permissions-policy']).toContain('camera=()');
    expect(headerMap['permissions-policy']).toContain('geolocation=()');
    expect(headerMap['cross-origin-opener-policy']).toBe('same-origin');

    const surveyRule = config.headers?.find((r) => r.source === '/anket');
    const surveyHeaders = Object.fromEntries(
      (surveyRule?.headers ?? []).map((h) => [h.key.toLowerCase(), h.value])
    );
    expect(surveyHeaders['referrer-policy']).toBe('no-referrer');
  });
});

describe('Survey API POST validation, normalization, privacy & GitHub storage (api/survey.ts)', () => {
  let savedEnv: Record<string, string | undefined>;

  beforeEach(() => {
    savedEnv = captureEnv();
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;
    delete process.env.SURVEY_ALLOWED_ORIGINS;
    delete process.env.SURVEY_DEV_MODE;
    delete process.env.SURVEY_RATE_LIMIT_MAX;
    delete process.env.SURVEY_RATE_LIMIT_WINDOW_MS;
    delete process.env.GITHUB_REPO;
    delete process.env.GITHUB_BRANCH;
    delete process.env.GITHUB_COMMIT_AUTHOR_NAME;
    delete process.env.GITHUB_COMMIT_AUTHOR_EMAIL;
    process.env.GITHUB_SURVEY_TOKEN = 'test-survey-token-123';
    resetRateLimitStore();
    setRateLimitStore(null);
  });

  afterEach(() => {
    restoreEnv(savedEnv);
    resetRateLimitStore();
    setRateLimitStore(null);
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('HTTP methods & CORS/Allow contract', () => {
    it('handles OPTIONS preflight for allowlisted origin with 204 and strict CORS/security headers (no wildcard)', async () => {
      const mock = createMockRes();
      await handler(
        { method: 'OPTIONS', headers: { origin: PROD_ORIGIN } },
        mock.res
      );

      expect(mock.res.statusCode).toBe(204);
      expect(mock.getBody()).toBe('');
      expect(mock.headers['access-control-allow-origin']).toBe(PROD_ORIGIN);
      expect(mock.headers['access-control-allow-methods']).toBe('GET, POST, OPTIONS');
      expect(mock.headers['access-control-allow-headers']).toBe('Content-Type');
      expect(mock.headers['vary']).toBe('Origin');
      expect(mock.headers['cache-control']).toBe(
        'no-store, no-cache, must-revalidate, private'
      );
      expect(mock.headers['pragma']).toBe('no-cache');
      expect(mock.headers['x-content-type-options']).toBe('nosniff');
      expect(mock.headers['cross-origin-resource-policy']).toBe('same-origin');
    });

    it('rejects OPTIONS preflight for non-allowlisted origin with 403 FORBIDDEN_ORIGIN', async () => {
      const mock = createMockRes();
      await handler(
        { method: 'OPTIONS', headers: { origin: 'https://evil.example' } },
        mock.res
      );

      expect(mock.res.statusCode).toBe(403);
      expect(mock.getJson()?.code).toBe('FORBIDDEN_ORIGIN');
      expect(mock.headers['access-control-allow-origin']).toBeUndefined();
    });

    it.each(['PUT', 'DELETE', 'PATCH'])(
      'rejects unsupported %s method with 405 METHOD_NOT_ALLOWED and Allow header',
      async (method) => {
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(
          {
            method,
            headers: {
              origin: PROD_ORIGIN,
              'x-vercel-forwarded-for': CAMPUS_IP,
            },
          },
          mock.res
        );

        expect(mock.res.statusCode).toBe(405);
        expect(mock.headers['allow']).toBe('GET, POST, OPTIONS');
        expect(mock.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(mock.headers['access-control-allow-origin']).toBe(PROD_ORIGIN);
        expect(mock.getJson()).toMatchObject({
          ok: false,
          code: 'METHOD_NOT_ALLOWED',
        });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );
  });

  describe('Request body parsing & UTF-8 byte-accurate MAX_BODY_BYTES protection (parseRequestBody)', () => {
    it('reads chunked UTF-8 string streams when req.body is undefined', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const json = JSON.stringify(
        createValidPayload({
          demographics: { campus: 'beytepe', housing: 'hu_yurt' },
        })
      );
      const mid = Math.floor(json.length / 2);
      const req = createStreamPostReq([json.slice(0, mid), json.slice(mid)]);

      const mock = createMockRes();
      await handler(req, mock.res);

      expect(mock.res.statusCode).toBe(201);
      expect(mock.getJson()?.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('decodes chunked Uint8Array streams including multi-byte UTF-8 characters split across chunk boundaries', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const encoder = new TextEncoder();
      const payloadWithUtf8Note = JSON.stringify(
        createValidPayload({
          note: 'Hacettepe Beytepe öğrenci harcaması — ğüşiöç',
          demographics: { campus: 'sihhiye', degree: 'lisans' },
        })
      );
      const allBytes = encoder.encode(payloadWithUtf8Note);
      // Split right inside a multi-byte UTF-8 sequence to ensure Buffer.concat decodes cleanly
      const idx = allBytes.findIndex((b) => b >= 0xc0);
      const chunk1 = allBytes.subarray(0, idx + 1);
      const chunk2 = allBytes.subarray(idx + 1);

      const mock = createMockRes();
      await handler(createStreamPostReq([chunk1, chunk2]), mock.res);

      expect(mock.res.statusCode).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('rejects stream payloads exceeding 16 KB (MAX_BODY_BYTES) with 413 PAYLOAD_TOO_LARGE and destroys stream immediately', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const onPause = vi.fn();
      const onDestroy = vi.fn();
      const chunkA = 'a'.repeat(10 * 1024);
      const chunkB = 'b'.repeat(6 * 1024 + 1); // total 16,385 bytes > 16,384
      const chunkC = 'c'.repeat(100);

      const mock = createMockRes();
      await handler(
        createStreamPostReq([chunkA, chunkB, chunkC], { onPause, onDestroy }),
        mock.res
      );

      expect(mock.res.statusCode).toBe(413);
      expect(mock.getJson()).toMatchObject({
        ok: false,
        code: 'PAYLOAD_TOO_LARGE',
      });
      expect(onPause).toHaveBeenCalledTimes(1);
      expect(onDestroy).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('measures UTF-8 byte length (not UTF-16 length) and rejects multi-byte payloads > 16 KB with 413 PAYLOAD_TOO_LARGE', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      // 6,000 x '€' (3 bytes each in UTF-8 = 18,000 bytes > 16,384), while UTF-16 .length is ~6,200 < 16,384
      const multibytePayload = JSON.stringify({
        ...createValidPayload(),
        padding: '€'.repeat(6_000),
      });
      expect(multibytePayload.length).toBeLessThan(16 * 1024);
      expect(Buffer.byteLength(multibytePayload, 'utf8')).toBeGreaterThan(16 * 1024);

      const stringMock = createMockRes();
      await handler(createPostReq(multibytePayload), stringMock.res);
      expect(stringMock.res.statusCode).toBe(413);
      expect(stringMock.getJson()?.code).toBe('PAYLOAD_TOO_LARGE');

      const onDestroy = vi.fn();
      const streamMock = createMockRes();
      await handler(
        createStreamPostReq([multibytePayload], { onDestroy }),
        streamMock.res
      );
      expect(streamMock.res.statusCode).toBe(413);
      expect(streamMock.getJson()?.code).toBe('PAYLOAD_TOO_LARGE');
      expect(onDestroy).toHaveBeenCalledTimes(1);

      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('fast-fails with 413 PAYLOAD_TOO_LARGE when Content-Length header exceeds 16 KB', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const onDestroy = vi.fn();
      const mock = createMockRes();
      await handler(
        createStreamPostReq(['{"consent":true}'], {
          headers: { 'content-length': String(16 * 1024 + 1) },
          onDestroy,
        }),
        mock.res
      );

      expect(mock.res.statusCode).toBe(413);
      expect(mock.getJson()?.code).toBe('PAYLOAD_TOO_LARGE');
      expect(onDestroy).toHaveBeenCalledTimes(1);
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects oversized pre-parsed req.body objects with 413 PAYLOAD_TOO_LARGE', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq({
          ...createValidPayload(),
          padding: '€'.repeat(6_000),
        }),
        mock.res
      );

      expect(mock.res.statusCode).toBe(413);
      expect(mock.getJson()?.code).toBe('PAYLOAD_TOO_LARGE');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('handles stream error events with 400 INVALID_JSON', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const req = createStreamPostReq(['{"consent":true'], {
        error: new Error('socket hang up'),
      });
      const mock = createMockRes();
      await handler(req, mock.res);

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('INVALID_JSON');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each([
      ['malformed JSON string', '{invalid json'],
      ['empty JSON string', ''],
      ['JSON array string', '[]'],
      ['JSON number primitive string', '123'],
      ['JSON string primitive string', '"hello"'],
      ['JSON boolean primitive string', 'true'],
      ['JSON null primitive string', 'null'],
      ['pre-parsed JSON array', []],
      ['pre-parsed null body', null],
      ['pre-parsed number primitive', 42],
      ['pre-parsed boolean primitive', true],
    ])('rejects %s with 400 INVALID_JSON', async (_label, body) => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(body), mock.res);

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()).toMatchObject({
        ok: false,
        code: 'INVALID_JSON',
      });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects malformed JSON delivered via stream with 400 INVALID_JSON', async () => {
      const mock = createMockRes();
      await handler(createStreamPostReq(['{"consent":', ' broken']), mock.res);

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('INVALID_JSON');
    });
  });

  describe('Honeypot & consent validation', () => {
    it('silently returns 200 { ok: true } without calling fetch when honeypot website is filled', async () => {
      delete process.env.GITHUB_SURVEY_TOKEN;
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq({
          website: 'https://spam-bot.example',
          consent: false,
          amounts: null,
        }),
        mock.res
      );

      expect(mock.res.statusCode).toBe(200);
      expect(mock.getJson()).toEqual({ ok: true });
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it.each(['', '   ', null, undefined])(
      'does not trigger honeypot for empty/whitespace website value (%j)',
      async (website) => {
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq({ website, consent: false }), mock.res);

        expect(mock.res.statusCode).toBe(400);
        expect(mock.getJson()?.code).toBe('CONSENT_REQUIRED');
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it.each([false, 'true', 1, null, undefined])(
      'rejects non-boolean-true consent (%j) with 400 CONSENT_REQUIRED',
      async (consent) => {
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq(createValidPayload({ consent })), mock.res);

        expect(mock.res.statusCode).toBe(400);
        expect(mock.getJson()?.code).toBe('CONSENT_REQUIRED');
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );
  });

  describe('Amounts validation matrix & boundary checks', () => {
    it.each([undefined, null, [], '1000', 1000])(
      'rejects missing, null, array, or non-object amounts (%j) with 400 INVALID_AMOUNTS',
      async (amounts) => {
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq({ consent: true, amounts }), mock.res);

        expect(mock.res.statusCode).toBe(400);
        expect(mock.getJson()?.code).toBe('INVALID_AMOUNTS');
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it.each([
      ['negative value', -1],
      ['small negative decimal', -0.01],
      ['NaN', Number.NaN],
      ['positive Infinity', Number.POSITIVE_INFINITY],
      ['negative Infinity', Number.NEGATIVE_INFINITY],
      ['numeric string', '1000'],
      ['null value', null],
      ['undefined/missing group', undefined],
    ])('rejects invalid group amount (%s) with 400 INVALID_AMOUNT_VALUE', async (_label, badVal) => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({ gida: badVal }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('INVALID_AMOUNT_VALUE');
      expect(String(mock.getJson()?.message)).toContain('gida');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects fewer than 3 active spending groups with 400 MIN_GROUPS_REQUIRED', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 2000,
              ulastirma: 1000,
              barinma: 0,
              yemekhane_kafe: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('MIN_GROUPS_REQUIRED');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects dust 3rd group that rounds to 0.0% share after 1-decimal normalization with 400 MIN_GROUPS_REQUIRED', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 500,
              ulastirma: 500,
              barinma: 0.01,
              yemekhane_kafe: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('MIN_GROUPS_REQUIRED');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('accepts 3rd active group that represents at least 0.1% share when total is within range', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 500,
              ulastirma: 499,
              barinma: 1, // 0.1% share
              yemekhane_kafe: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      expect((mock.getJson()?.shares as Record<string, number>).barinma).toBe(0.1);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('validates optional client-supplied total_try in memory against [500, 250_000] without persisting it', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const badTotal = createMockRes();
      await handler(
        createPostReq(createValidPayload({ total_try: 499 })),
        badTotal.res
      );
      expect(badTotal.res.statusCode).toBe(400);
      expect(badTotal.getJson()?.code).toBe('TOTAL_OUT_OF_RANGE');
      expect(fetchMock).not.toHaveBeenCalled();

      const okTotal = createMockRes();
      await handler(
        createPostReq(createValidPayload({ total_try: 10_000 })),
        okTotal.res
      );
      expect(okTotal.res.statusCode).toBe(201);
      const ghBody = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
        content: string;
      };
      const stored = JSON.parse(
        Buffer.from(ghBody.content, 'base64').toString('utf8')
      ) as Record<string, unknown>;
      expect(stored).not.toHaveProperty('total_try');
    });

    it('rejects totalTry below 500 (499.99) and above 250,000 (250,000.01) with 400 TOTAL_OUT_OF_RANGE', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const belowMin = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 200,
              ulastirma: 200,
              barinma: 99.99,
              yemekhane_kafe: 0,
            }),
          })
        ),
        belowMin.res
      );
      expect(belowMin.res.statusCode).toBe(400);
      expect(belowMin.getJson()?.code).toBe('TOTAL_OUT_OF_RANGE');

      const aboveMax = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 100_000,
              ulastirma: 100_000,
              barinma: 50_000.01,
              yemekhane_kafe: 0,
            }),
          })
        ),
        aboveMax.res
      );
      expect(aboveMax.res.statusCode).toBe(400);
      expect(aboveMax.getJson()?.code).toBe('TOTAL_OUT_OF_RANGE');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('accepts exact boundary totals of 500 and 250,000', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const exactMin = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 200,
              ulastirma: 200,
              barinma: 100,
              yemekhane_kafe: 0,
            }),
          })
        ),
        exactMin.res
      );
      expect(exactMin.res.statusCode).toBe(201);

      const exactMax = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 100_000,
              ulastirma: 100_000,
              barinma: 50_000,
              yemekhane_kafe: 0,
            }),
          })
        ),
        exactMax.res
      );
      expect(exactMax.res.statusCode).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('Share normalization (1-decimal privacy-minimized shares summing to 100.0)', () => {
    it('normalizes 3 equal groups (1000/1000/1000) to exact 100.0 with +0.1 residual on largest group', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 1000,
              ulastirma: 1000,
              barinma: 1000,
              yemekhane_kafe: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const shares = mock.getJson()?.shares as Record<string, number>;
      expect(shares).toEqual({
        gida: 33.4,
        ulastirma: 33.3,
        barinma: 33.3,
        yemekhane_kafe: 0,
        giyim: 0,
        spor_kultur: 0,
        iletisim: 0,
        alkol_tutun: 0,
        egitim: 0,
      });
      expect(sumSharesInTenths(shares)).toBe(1_000);
    });

    it('applies +0.1 residual specifically to the uniquely largest group so shares sum to exact 100.0', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 333.33,
              ulastirma: 333.33,
              barinma: 333.35,
              yemekhane_kafe: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const shares = mock.getJson()?.shares as Record<string, number>;
      expect(shares.gida).toBe(33.3);
      expect(shares.ulastirma).toBe(33.3);
      expect(shares.barinma).toBe(33.4);
      expect(sumSharesInTenths(shares)).toBe(1_000);
    });

    it('applies negative residual to largest group when rounded 1-decimal shares exceed 100.0', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      // 6 equal groups of 1000 => each raw share rounds to 16.7 (sum = 100.2, residual = -0.2)
      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 1000,
              ulastirma: 1000,
              barinma: 1000,
              yemekhane_kafe: 1000,
              giyim: 1000,
              spor_kultur: 1000,
              iletisim: 0,
              alkol_tutun: 0,
              egitim: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const shares = mock.getJson()?.shares as Record<string, number>;
      expect(shares.gida).toBe(16.5);
      expect(shares.ulastirma).toBe(16.7);
      expect(sumSharesInTenths(shares)).toBe(1_000);
    });
  });

  describe('Optional demographics validation (parseOptionalDemographic)', () => {
    it('accepts valid nested demographics and persists them in the stored payload', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            demographics: {
              campus: 'beytepe',
              housing: 'hu_yurt',
              degree: 'lisans',
              grade: '3',
            },
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const ghBody = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
        content: string;
      };
      const stored = JSON.parse(
        Buffer.from(ghBody.content, 'base64').toString('utf8')
      ) as { demographics: Record<string, string | null> };
      expect(stored.demographics).toEqual({
        campus: 'beytepe',
        housing: 'hu_yurt',
        degree: 'lisans',
        grade: '3',
      });
    });

    it('accepts valid top-level demographic fields when body.demographics is omitted', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            campus: 'sihhiye',
            housing: 'ev_kira',
            degree: 'yuksek_lisans',
            grade: 'lisansustu',
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const ghBody = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
        content: string;
      };
      const stored = JSON.parse(
        Buffer.from(ghBody.content, 'base64').toString('utf8')
      ) as { demographics: Record<string, string | null> };
      expect(stored.demographics).toEqual({
        campus: 'sihhiye',
        housing: 'ev_kira',
        degree: 'yuksek_lisans',
        grade: 'lisansustu',
      });
    });

    it('normalizes empty string, null, and undefined demographic values to null', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            demographics: {
              campus: '',
              housing: null,
              degree: undefined,
            },
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const ghBody = JSON.parse(fetchMock.mock.calls[0][1].body as string) as {
        content: string;
      };
      const stored = JSON.parse(
        Buffer.from(ghBody.content, 'base64').toString('utf8')
      ) as { demographics: Record<string, string | null> };
      expect(stored.demographics).toEqual({
        campus: null,
        housing: null,
        degree: null,
        grade: null,
      });
    });

    it.each([
      ['nested invalid campus', { demographics: { campus: 'odtu' } }],
      ['nested invalid housing', { demographics: { housing: 'otel' } }],
      ['nested invalid degree', { demographics: { degree: 'lise' } }],
      ['nested invalid grade', { demographics: { grade: '9' } }],
      ['nested non-string grade', { demographics: { grade: 3 } }],
      ['top-level invalid campus', { campus: 'invalid_campus' }],
      ['top-level invalid housing', { housing: 'invalid_housing' }],
      ['top-level invalid degree', { degree: 'invalid_degree' }],
      ['top-level invalid grade', { grade: 'invalid_grade' }],
    ])('rejects %s with 400 INVALID_DEMOGRAPHIC', async (_label, extra) => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload(extra)), mock.res);

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('INVALID_DEMOGRAPHIC');
      expect(fetchMock).not.toHaveBeenCalled();
    });
  });

  describe('Storage configuration, KVKK privacy minimization & GitHub Contents API (Issue #4)', () => {
    it.each([undefined, '   '])(
      'returns 503 STORAGE_NOT_CONFIGURED when GITHUB_SURVEY_TOKEN is missing or blank (%j)',
      async (token) => {
        if (token === undefined) delete process.env.GITHUB_SURVEY_TOKEN;
        else process.env.GITHUB_SURVEY_TOKEN = token;

        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq(createValidPayload()), mock.res);

        expect(mock.res.statusCode).toBe(503);
        expect(mock.getJson()?.code).toBe('STORAGE_NOT_CONFIGURED');
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it.each(['invalid-repo', 'owner/repo/extra', 'owner/repo?foo=bar', '../evil/repo'])(
      'returns 503 STORAGE_NOT_CONFIGURED when GITHUB_REPO is invalid (%s)',
      async (repo) => {
        process.env.GITHUB_REPO = repo;
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq(createValidPayload()), mock.res);

        expect(mock.res.statusCode).toBe(503);
        expect(mock.getJson()?.code).toBe('STORAGE_NOT_CONFIGURED');
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it('commits privacy-minimized JSON (no total_try, 1-decimal shares, zero PII) with neutral bot author/committer and hour-rounded date', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-04-15T14:37:52.987Z'));

      process.env.GITHUB_SURVEY_TOKEN = 'ghp_secret_survey_token';
      process.env.GITHUB_REPO = 'ahasdemir/hacettepe-price-index';
      process.env.GITHUB_BRANCH = 'survey-data';

      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            // Attempt to sneak PII fields in payload
            name: 'Ali Veli',
            email: 'ali@hacettepe.edu.tr',
            student_id: '2210356001',
            demographics: {
              campus: 'beytepe',
              housing: 'kyk',
              degree: 'doktora',
              grade: '5+',
            },
          }),
          {
            'x-vercel-forwarded-for': CAMPUS_IP,
            'x-forwarded-for': '193.140.225.44, 10.0.0.1',
            'user-agent': 'Mozilla/5.0 SecretBrowser/99.0',
            cookie: 'session=top-secret-cookie',
            referer: 'https://hpi.example/anket?uid=12345',
          }
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      const resJson = mock.getJson();
      expect(resJson).not.toBeNull();
      expect(resJson?.ok).toBe(true);
      expect(typeof resJson?.id).toBe('string');
      expect(resJson?.id).toMatch(UUID_V4_RE);
      expect(resJson?.submitted_at).toBe('2026-04-15T14:00:00Z');
      expect(resJson).not.toHaveProperty('total_try');

      const id = resJson?.id as string;
      const responseShares = resJson?.shares as Record<string, number>;
      expect(sumSharesInTenths(responseShares)).toBe(1_000);

      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
        string,
        { method: string; headers: Record<string, string>; body: string },
      ];

      expect(calledUrl).toBe(
        `https://api.github.com/repos/ahasdemir/hacettepe-price-index/contents/data/survey/responses/2026-04/${id}.json`
      );
      expect(calledInit.method).toBe('PUT');
      expect(calledInit.headers).toEqual({
        Authorization: 'Bearer ghp_secret_survey_token',
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'hacettepe-price-index-survey',
        'X-GitHub-Api-Version': '2022-11-28',
      });

      const commitPayload = JSON.parse(calledInit.body) as {
        message: string;
        content: string;
        branch: string;
        author: { name: string; email: string; date: string };
        committer: { name: string; email: string; date: string };
      };
      expect(commitPayload.branch).toBe('survey-data');
      expect(commitPayload.message).toBe(
        `chore(survey): add anonymous response ${id.slice(0, 8)}`
      );
      expect(commitPayload.author).toEqual({
        name: DEFAULT_COMMIT_AUTHOR_NAME,
        email: DEFAULT_COMMIT_AUTHOR_EMAIL,
        date: '2026-04-15T14:00:00Z',
      });
      expect(commitPayload.committer).toEqual({
        name: DEFAULT_COMMIT_AUTHOR_NAME,
        email: DEFAULT_COMMIT_AUTHOR_EMAIL,
        date: '2026-04-15T14:00:00Z',
      });

      const decodedUtf8 = Buffer.from(commitPayload.content, 'base64').toString('utf8');
      expect(decodedUtf8.endsWith('\n')).toBe(true);

      // Privacy guarantee: zero IP, headers, PII, or raw total_try in stored JSON
      expect(decodedUtf8).not.toContain(CAMPUS_IP);
      expect(decodedUtf8).not.toContain('10.0.0.1');
      expect(decodedUtf8).not.toContain('SecretBrowser');
      expect(decodedUtf8).not.toContain('top-secret-cookie');
      expect(decodedUtf8).not.toContain('uid=12345');
      expect(decodedUtf8).not.toContain('Ali Veli');
      expect(decodedUtf8).not.toContain('ali@hacettepe.edu.tr');
      expect(decodedUtf8).not.toContain('2210356001');
      expect(decodedUtf8).not.toContain('total_try');

      const storedRecord = JSON.parse(decodedUtf8) as Record<string, unknown>;
      expect(Object.keys(storedRecord).sort()).toEqual([
        'demographics',
        'id',
        'schema_version',
        'shares',
        'submitted_at',
      ]);
      expect(storedRecord).toEqual({
        schema_version: 1,
        id,
        submitted_at: '2026-04-15T14:00:00Z',
        shares: responseShares,
        demographics: {
          campus: 'beytepe',
          housing: 'kyk',
          degree: 'doktora',
          grade: '5+',
        },
      });
    });

    it('uses default GITHUB_REPO and GITHUB_BRANCH when env overrides are unset', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-05-02T09:59:59.000Z'));

      delete process.env.GITHUB_REPO;
      delete process.env.GITHUB_BRANCH;

      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);

      expect(mock.res.statusCode).toBe(201);
      const id = mock.getJson()?.id as string;
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [
        string,
        { body: string },
      ];
      expect(calledUrl).toBe(
        `https://api.github.com/repos/ahasdemir/hacettepe-price-index/contents/data/survey/responses/2026-05/${id}.json`
      );
      const commitPayload = JSON.parse(calledInit.body) as { branch: string };
      expect(commitPayload.branch).toBe('main');
    });

    it.each([422, 401])(
      'returns 502 STORAGE_WRITE_FAILED without retrying on non-retryable GitHub 4xx status (%i)',
      async (status) => {
        const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
        const fetchMock = vi.fn().mockResolvedValue({
          ok: false,
          status,
          text: vi.fn().mockResolvedValue(JSON.stringify({ message: `GitHub error ${status}` })),
        });
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq(createValidPayload()), mock.res);

        expect(mock.res.statusCode).toBe(502);
        expect(mock.getJson()).toMatchObject({
          ok: false,
          code: 'STORAGE_WRITE_FAILED',
        });
        expect(fetchMock).toHaveBeenCalledTimes(1);
        expect(errSpy).toHaveBeenCalledOnce();
        const logged = JSON.parse(String(errSpy.mock.calls[0][0])) as Record<string, unknown>;
        expect(logged.event).toBe('survey_github_storage_error');
        expect(logged.status).toBe(status);
        expect(logged.retryable).toBe(false);
        expect(String(logged.error_body)).toContain(`GitHub error ${status}`);
      }
    );

    it('retries bounded times on GitHub 500/5xx and returns 502 STORAGE_WRITE_FAILED after exhaustion', async () => {
      process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fetchMock = vi.fn().mockResolvedValue({
        ok: false,
        status: 500,
        headers: new Headers(),
        text: vi.fn().mockResolvedValue('Internal Server Error'),
      });
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);

      expect(mock.res.statusCode).toBe(502);
      expect(mock.getJson()).toMatchObject({
        ok: false,
        code: 'STORAGE_WRITE_FAILED',
      });
      expect(fetchMock).toHaveBeenCalledTimes(GITHUB_MAX_ATTEMPTS);
      expect(errSpy).toHaveBeenCalledTimes(GITHUB_MAX_ATTEMPTS);
      for (const call of fetchMock.mock.calls) {
        expect((call[1] as { signal?: AbortSignal }).signal).toBeInstanceOf(AbortSignal);
      }
    });

    it('retries on 429 (with Retry-After) and 503 and succeeds when a later attempt returns 201', async () => {
      process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 429,
          headers: new Headers({ 'retry-after': '1' }),
          text: vi.fn().mockResolvedValue('API rate limit exceeded'),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 503,
          headers: new Headers(),
          text: vi.fn().mockResolvedValue('Service Unavailable'),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: vi.fn().mockResolvedValue({ content: { sha: 'ok' } }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);

      expect(mock.res.statusCode).toBe(201);
      expect(mock.getJson()?.ok).toBe(true);
      expect(fetchMock).toHaveBeenCalledTimes(3);
      expect(errSpy).toHaveBeenCalledTimes(2);
      for (const call of errSpy.mock.calls) {
        expect(String(call[0])).not.toContain('ghp_');
      }
    });

    it('retries bounded times on network/timeout errors and returns 502 STORAGE_WRITE_FAILED if all attempts fail', async () => {
      process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
      const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      const timeoutErr = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
      const fetchMock = vi.fn().mockRejectedValue(timeoutErr);
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);

      expect(mock.res.statusCode).toBe(502);
      expect(mock.getJson()).toMatchObject({
        ok: false,
        code: 'STORAGE_WRITE_FAILED',
      });
      expect(fetchMock).toHaveBeenCalledTimes(GITHUB_MAX_ATTEMPTS);
      expect(errSpy).toHaveBeenCalledTimes(GITHUB_MAX_ATTEMPTS);
      const logged = JSON.parse(String(errSpy.mock.calls[0][0])) as Record<string, unknown>;
      expect(logged.error_name).toBe('TimeoutError');
    });

    it('recovers after a transient network error when retry succeeds', async () => {
      process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const fetchMock = vi
        .fn()
        .mockRejectedValueOnce(new Error('ECONNRESET'))
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: vi.fn().mockResolvedValue({ content: { sha: 'abc' } }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);

      expect(mock.res.statusCode).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
  });

  describe('Idempotency via optional request_id (UUID)', () => {
    const VALID_REQUEST_ID = '550e8400-e29b-41d4-a716-446655440000';

    it('uses validated lowercase request_id as record id and GitHub file path', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-10T11:20:00.000Z'));

      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({ request_id: VALID_REQUEST_ID.toUpperCase() })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      expect(mock.getJson()?.id).toBe(VALID_REQUEST_ID);
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const [calledUrl, calledInit] = fetchMock.mock.calls[0] as [string, { body: string; signal: AbortSignal }];
      expect(calledUrl).toContain(`/contents/data/survey/responses/2026-06/${VALID_REQUEST_ID}.json`);
      expect(calledInit.signal).toBeInstanceOf(AbortSignal);
      const commitPayload = JSON.parse(calledInit.body) as { content: string };
      const stored = JSON.parse(Buffer.from(commitPayload.content, 'base64').toString('utf8')) as { id: string };
      expect(stored.id).toBe(VALID_REQUEST_ID);
    });

    it.each(['not-a-uuid', '../etc/passwd', '12345', 42, '00000000-0000-0000-0000-000000000000'])(
      'rejects invalid request_id (%j) with 400 INVALID_REQUEST_ID without calling GitHub',
      async (badId) => {
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(createPostReq(createValidPayload({ request_id: badId })), mock.res);

        expect(mock.res.statusCode).toBe(400);
        expect(mock.getJson()?.code).toBe('INVALID_REQUEST_ID');
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );

    it.each([422, 409])(
      'treats GitHub %i on retried request_id as idempotent 201 success when GET confirms file exists',
      async (conflictStatus) => {
        process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
        const fetchMock = vi
          .fn()
          .mockResolvedValueOnce({
            ok: false,
            status: conflictStatus,
            headers: new Headers(),
            text: vi.fn().mockResolvedValue('{"message":"Invalid request. \\"sha\\" wasn\'t supplied."}'),
          })
          .mockResolvedValueOnce({
            ok: true,
            status: 200,
            json: vi.fn().mockResolvedValue({ sha: 'existing-file-sha' }),
          });
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(
          createPostReq(createValidPayload({ request_id: VALID_REQUEST_ID })),
          mock.res
        );

        expect(mock.res.statusCode).toBe(201);
        expect(mock.getJson()).toMatchObject({
          ok: true,
          id: VALID_REQUEST_ID,
          idempotent: true,
        });
        expect(fetchMock).toHaveBeenCalledTimes(2);
        expect((fetchMock.mock.calls[0][1] as { method: string }).method).toBe('PUT');
        expect((fetchMock.mock.calls[1][1] as { method: string }).method).toBe('GET');
        expect(String(fetchMock.mock.calls[1][0])).toContain('?ref=');
      }
    );

    it('returns 502 when request_id PUT returns 422 and GET returns 404 (not an existing file)', async () => {
      process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 422,
          headers: new Headers(),
          text: vi.fn().mockResolvedValue('{"message":"Branch not found"}'),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          text: vi.fn().mockResolvedValue('{"message":"Not Found"}'),
        });
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(createValidPayload({ request_id: VALID_REQUEST_ID })),
        mock.res
      );

      expect(mock.res.statusCode).toBe(502);
      expect(mock.getJson()?.code).toBe('STORAGE_WRITE_FAILED');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });

    it('retries PUT when request_id gets 409 branch race and GET returns 404, then succeeds on 2nd PUT', async () => {
      process.env.SURVEY_GITHUB_RETRY_DELAY_MS = '0';
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const fetchMock = vi
        .fn()
        .mockResolvedValueOnce({
          ok: false,
          status: 409,
          headers: new Headers(),
          text: vi.fn().mockResolvedValue('{"message":"Conflict"}'),
        })
        .mockResolvedValueOnce({
          ok: false,
          status: 404,
          text: vi.fn().mockResolvedValue('{"message":"Not Found"}'),
        })
        .mockResolvedValueOnce({
          ok: true,
          status: 201,
          json: vi.fn().mockResolvedValue({ content: { sha: 'created' } }),
        });
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(createValidPayload({ request_id: VALID_REQUEST_ID })),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      expect(mock.getJson()?.id).toBe(VALID_REQUEST_ID);
      expect(mock.getJson()?.idempotent).toBeUndefined();
      expect(fetchMock).toHaveBeenCalledTimes(3);
    });
  });
});
