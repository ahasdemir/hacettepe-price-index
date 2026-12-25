import { afterEach, describe, expect, it } from 'vitest';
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
