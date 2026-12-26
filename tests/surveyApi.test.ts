import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import handler, {
  extractClientIp,
  HACETTEPE_IP_CIDRS,
  isHacettepeIp,
  matchesCidr,
  normalizeIpString,
  parseIpv4,
  parseIpv6,
  type SurveyRequest,
  type SurveyResponse,
} from '../api/survey';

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
  } = {}
): SurveyRequest {
  const emitter = new EventEmitter();
  let scheduled = false;

  const scheduleEmit = () => {
    if (scheduled) return;
    scheduled = true;
    queueMicrotask(() => {
      for (const chunk of chunks) {
        emitter.emit('data', chunk);
      }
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
      'x-vercel-forwarded-for': CAMPUS_IP,
      ...options.headers,
    },
    on(event: string, listener: (...args: unknown[]) => void) {
      emitter.on(event, listener);
      scheduleEmit();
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

function sumSharesInBasisPoints(shares: Record<string, number>): number {
  return Object.values(shares).reduce((acc, value) => acc + Math.round(value * 100), 0);
}

describe('Hacettepe IP range & CIDR matching (api/survey.ts)', () => {
  const originalAllowAll = process.env.SURVEY_ALLOW_ALL_IPS;
  const originalExtraCidrs = process.env.SURVEY_EXTRA_ALLOWED_CIDRS;
  const originalGithubToken = process.env.GITHUB_SURVEY_TOKEN;

  afterEach(() => {
    if (originalAllowAll === undefined) delete process.env.SURVEY_ALLOW_ALL_IPS;
    else process.env.SURVEY_ALLOW_ALL_IPS = originalAllowAll;

    if (originalExtraCidrs === undefined) delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;
    else process.env.SURVEY_EXTRA_ALLOWED_CIDRS = originalExtraCidrs;

    if (originalGithubToken === undefined) delete process.env.GITHUB_SURVEY_TOKEN;
    else process.env.GITHUB_SURVEY_TOKEN = originalGithubToken;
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

  it('parses and normalizes malformed/chain/port IP inputs safely', () => {
    expect(normalizeIpString('193.140.224.10, 10.0.0.1')).toBe('193.140.224.10');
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

  it('prefers trusted Vercel edge headers over client-spoofable x-forwarded-for', () => {
    const req: SurveyRequest = {
      headers: {
        'x-forwarded-for': '193.140.224.10',
        'x-vercel-forwarded-for': '88.241.10.20',
      },
    };
    expect(extractClientIp(req)).toBe('88.241.10.20');
  });

  it('GET /api/survey returns eligible=true for Hacettepe IP and eligible=false otherwise without leaking IP', async () => {
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;

    const campusMock = createMockRes();
    await handler(
      { method: 'GET', headers: { 'x-vercel-forwarded-for': '193.140.225.44' } },
      campusMock.res
    );
    expect(campusMock.res.statusCode).toBe(200);
    expect(campusMock.getJson()).toEqual({ ok: true, eligible: true });
    expect(campusMock.getBody()).not.toContain('193.140.225.44');
    expect(campusMock.headers['cache-control']).toContain('no-store');

    const offCampusMock = createMockRes();
    await handler(
      { method: 'GET', headers: { 'x-vercel-forwarded-for': '85.105.12.34' } },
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
      {
        method: 'POST',
        headers: { 'x-vercel-forwarded-for': '85.105.12.34' },
        body: { consent: true, amounts: {} },
      },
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
      {
        method: 'POST',
        headers: { 'x-vercel-forwarded-for': '194.27.161.22' },
        body: { consent: false },
      },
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

describe('Survey API POST validation, normalization, privacy & GitHub storage (api/survey.ts)', () => {
  const savedEnv = {
    SURVEY_ALLOW_ALL_IPS: process.env.SURVEY_ALLOW_ALL_IPS,
    SURVEY_EXTRA_ALLOWED_CIDRS: process.env.SURVEY_EXTRA_ALLOWED_CIDRS,
    GITHUB_SURVEY_TOKEN: process.env.GITHUB_SURVEY_TOKEN,
    GITHUB_REPO: process.env.GITHUB_REPO,
    GITHUB_BRANCH: process.env.GITHUB_BRANCH,
  };

  beforeEach(() => {
    delete process.env.SURVEY_ALLOW_ALL_IPS;
    delete process.env.SURVEY_EXTRA_ALLOWED_CIDRS;
    process.env.GITHUB_SURVEY_TOKEN = 'test-survey-token-123';
    delete process.env.GITHUB_REPO;
    delete process.env.GITHUB_BRANCH;
  });

  afterEach(() => {
    for (const [key, value] of Object.entries(savedEnv)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  describe('HTTP methods & CORS/Allow contract', () => {
    it('handles OPTIONS preflight with 204, empty body, and CORS/security headers', async () => {
      const mock = createMockRes();
      await handler({ method: 'OPTIONS' }, mock.res);

      expect(mock.res.statusCode).toBe(204);
      expect(mock.getBody()).toBe('');
      expect(mock.headers['access-control-allow-origin']).toBe('*');
      expect(mock.headers['access-control-allow-methods']).toBe('GET, POST, OPTIONS');
      expect(mock.headers['access-control-allow-headers']).toBe('Content-Type');
      expect(mock.headers['cache-control']).toBe(
        'no-store, no-cache, must-revalidate, private'
      );
      expect(mock.headers['pragma']).toBe('no-cache');
      expect(mock.headers['x-content-type-options']).toBe('nosniff');
    });

    it.each(['PUT', 'DELETE', 'PATCH'])(
      'rejects unsupported %s method with 405 METHOD_NOT_ALLOWED and Allow header',
      async (method) => {
        const fetchMock = createGitHubSuccessFetchMock();
        vi.stubGlobal('fetch', fetchMock);

        const mock = createMockRes();
        await handler(
          { method, headers: { 'x-vercel-forwarded-for': CAMPUS_IP } },
          mock.res
        );

        expect(mock.res.statusCode).toBe(405);
        expect(mock.headers['allow']).toBe('GET, POST, OPTIONS');
        expect(mock.headers['content-type']).toBe('application/json; charset=utf-8');
        expect(mock.headers['access-control-allow-methods']).toBe('GET, POST, OPTIONS');
        expect(mock.getJson()).toMatchObject({
          ok: false,
          code: 'METHOD_NOT_ALLOWED',
        });
        expect(fetchMock).not.toHaveBeenCalled();
      }
    );
  });

  describe('Request body parsing & MAX_BODY_BYTES protection (parseRequestBody)', () => {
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

    it('decodes chunked Uint8Array streams including multi-byte UTF-8 characters', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const encoder = new TextEncoder();
      const payloadWithUtf8Note = JSON.stringify(
        createValidPayload({
          note: 'Hacettepe Beytepe öğrenci harcaması — ğüşıöç',
          demographics: { campus: 'sihhiye', degree: 'lisans' },
        })
      );
      const splitAt = payloadWithUtf8Note.indexOf('demographics');
      const chunk1 = encoder.encode(payloadWithUtf8Note.slice(0, splitAt));
      const chunk2 = encoder.encode(payloadWithUtf8Note.slice(splitAt));

      const mock = createMockRes();
      await handler(createStreamPostReq([chunk1, chunk2]), mock.res);

      expect(mock.res.statusCode).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });

    it('rejects stream payloads exceeding 16 KB (MAX_BODY_BYTES) with 400 INVALID_JSON', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const chunkA = 'a'.repeat(10 * 1024);
      const chunkB = 'b'.repeat(6 * 1024 + 1); // total 16,385 bytes > 16,384
      const chunkC = 'c'.repeat(100); // emitted after settled=true, must be ignored

      const mock = createMockRes();
      await handler(createStreamPostReq([chunkA, chunkB, chunkC]), mock.res);

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()).toMatchObject({
        ok: false,
        code: 'INVALID_JSON',
      });
      expect(mock.getJson()?.message).toContain('sınırı');
      expect(fetchMock).not.toHaveBeenCalled();
    });

    it('rejects string req.body exceeding 16 KB (MAX_BODY_BYTES) with 400 INVALID_JSON', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const oversized = JSON.stringify({
        ...createValidPayload(),
        padding: 'x'.repeat(16 * 1024),
      });
      expect(oversized.length).toBeGreaterThan(16 * 1024);

      const mock = createMockRes();
      await handler(createPostReq(oversized), mock.res);

      expect(mock.res.statusCode).toBe(400);
      expect(mock.getJson()?.code).toBe('INVALID_JSON');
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

    it('treats 0.004 as rounded-to-zero and rejects 2 active groups + 0.004 with 400 MIN_GROUPS_REQUIRED', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 500,
              ulastirma: 500,
              barinma: 0.004,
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

    it('accepts 0.005 as rounding to 0.01 (3rd active group) when total is within range', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(
        createPostReq(
          createValidPayload({
            amounts: createValidAmounts({
              gida: 500,
              ulastirma: 500,
              barinma: 0.005,
              yemekhane_kafe: 0,
            }),
          })
        ),
        mock.res
      );

      expect(mock.res.statusCode).toBe(201);
      expect(fetchMock).toHaveBeenCalledTimes(1);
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

  describe('Share normalization (normalizeShares)', () => {
    it('normalizes 3 equal groups (1000/1000/1000) to exact 100.00 with +0.01 residual on largest group', async () => {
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
        gida: 33.34,
        ulastirma: 33.33,
        barinma: 33.33,
        yemekhane_kafe: 0,
        giyim: 0,
        spor_kultur: 0,
        iletisim: 0,
        alkol_tutun: 0,
        egitim: 0,
      });
      expect(sumSharesInBasisPoints(shares)).toBe(10_000);
    });

    it('applies +0.01 residual specifically to the largest floating-point group so shares sum to exact 100.00', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      // 333.33 / 1000.01 -> 33.33, 333.33 / 1000.01 -> 33.33, 333.35 / 1000.01 -> 33.33 (sum = 99.99)
      // barinma is uniquely largest and must receive the +0.01 residual -> 33.34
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
      expect(shares.gida).toBe(33.33);
      expect(shares.ulastirma).toBe(33.33);
      expect(shares.barinma).toBe(33.34);
      expect(sumSharesInBasisPoints(shares)).toBe(10_000);
    });

    it('applies negative residual to largest group when rounded shares exceed 100.00', async () => {
      const fetchMock = createGitHubSuccessFetchMock();
      vi.stubGlobal('fetch', fetchMock);

      // 6 equal groups of 1000 => each raw share rounds to 16.67 (sum = 100.02, residual = -0.02)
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
      expect(shares.gida).toBe(16.65);
      expect(shares.ulastirma).toBe(16.67);
      expect(sumSharesInBasisPoints(shares)).toBe(10_000);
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

  describe('Storage configuration, privacy guarantees & GitHub Contents API', () => {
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

    it('commits anonymized UTC hour-rounded JSON via GitHub Contents API on 201 happy path with zero PII', async () => {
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

      const id = resJson?.id as string;
      const responseShares = resJson?.shares as Record<string, number>;
      expect(sumSharesInBasisPoints(responseShares)).toBe(10_000);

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
      };
      expect(commitPayload.branch).toBe('survey-data');
      expect(commitPayload.message).toBe(
        `chore(survey): add anonymous response ${id.slice(0, 8)}`
      );

      const decodedUtf8 = Buffer.from(commitPayload.content, 'base64').toString('utf8');
      expect(decodedUtf8.endsWith('\n')).toBe(true);

      // Privacy guarantee: zero IP, headers, or PII in stored JSON
      expect(decodedUtf8).not.toContain(CAMPUS_IP);
      expect(decodedUtf8).not.toContain('10.0.0.1');
      expect(decodedUtf8).not.toContain('SecretBrowser');
      expect(decodedUtf8).not.toContain('top-secret-cookie');
      expect(decodedUtf8).not.toContain('uid=12345');
      expect(decodedUtf8).not.toContain('Ali Veli');
      expect(decodedUtf8).not.toContain('ali@hacettepe.edu.tr');
      expect(decodedUtf8).not.toContain('2210356001');

      const storedRecord = JSON.parse(decodedUtf8) as Record<string, unknown>;
      expect(Object.keys(storedRecord).sort()).toEqual([
        'demographics',
        'id',
        'schema_version',
        'shares',
        'submitted_at',
        'total_try',
      ]);
      expect(storedRecord).toEqual({
        schema_version: 1,
        id,
        submitted_at: '2026-04-15T14:00:00Z',
        total_try: 10_000,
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

    it.each([500, 422, 401])(
      'returns 502 STORAGE_WRITE_FAILED when GitHub API responds with non-2xx status (%i)',
      async (status) => {
        const fetchMock = vi.fn().mockResolvedValue({
          ok: false,
          status,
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
      }
    );

    it('returns 502 STORAGE_WRITE_FAILED when fetch rejects with a network error', async () => {
      const fetchMock = vi.fn().mockRejectedValue(new Error('ECONNRESET'));
      vi.stubGlobal('fetch', fetchMock);

      const mock = createMockRes();
      await handler(createPostReq(createValidPayload()), mock.res);

      expect(mock.res.statusCode).toBe(502);
      expect(mock.getJson()).toMatchObject({
        ok: false,
        code: 'STORAGE_WRITE_FAILED',
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    });
  });
});
