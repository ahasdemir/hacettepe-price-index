/**
 * Hacettepe Öğrenci Harcama Anketi — Vercel Serverless Function (Node.js runtime)
 *
 * Accepts anonymous monthly TRY expenditure amounts across 9 COICOP-aligned
 * student spending groups, validates & normalizes shares to sum to 100.00%,
 * and commits the anonymized JSON response directly to the open-data GitHub
 * repository via the GitHub Contents API.
 *
 * Zero external npm dependencies. Strictly stores NO personal data (no name,
 * email, student ID, IP address, or user-agent).
 */

const SURVEY_GROUPS = [
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'iletisim',
  'alkol_tutun',
  'egitim',
] as const;

type SurveyGroupKey = (typeof SURVEY_GROUPS)[number];

const ALLOWED_CAMPUS = new Set(['beytepe', 'sihhiye', 'diger'] as const);
const ALLOWED_HOUSING = new Set([
  'hu_yurt',
  'kyk',
  'ozel_yurt',
  'ev_kira',
  'aile_yani',
] as const);
const ALLOWED_DEGREE = new Set(['lisans', 'yuksek_lisans', 'doktora'] as const);
const ALLOWED_GRADE = new Set([
  'hazirlik',
  '1',
  '2',
  '3',
  '4',
  '5+',
  'lisansustu',
] as const);

const MIN_ACTIVE_GROUPS = 3;
const MIN_TOTAL_TRY = 500;
const MAX_TOTAL_TRY = 250_000;
const MAX_BODY_BYTES = 16 * 1024;

const DEFAULT_GITHUB_REPO = 'ahasdemir/hacettepe-price-index';
const DEFAULT_GITHUB_BRANCH = 'main';
const REPO_PATTERN = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

interface SurveyRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
  on?: (event: string, listener: (...args: unknown[]) => void) => void;
}

interface SurveyResponse {
  statusCode: number;
  setHeader: (name: string, value: string) => void;
  end: (body?: string) => void;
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
  total_try: number;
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

function setSecurityAndCorsHeaders(res: SurveyResponse): void {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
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
  const bytes = new TextEncoder().encode(input);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeShares(
  amounts: Record<SurveyGroupKey, number>,
  totalTry: number
): Record<SurveyGroupKey, number> {
  const shares = {} as Record<SurveyGroupKey, number>;
  let sum = 0;
  let largestKey: SurveyGroupKey = SURVEY_GROUPS[0];
  let largestVal = -1;

  for (const key of SURVEY_GROUPS) {
    const share = round2((amounts[key] / totalTry) * 100);
    shares[key] = share;
    sum += share;
    if (amounts[key] > largestVal) {
      largestVal = amounts[key];
      largestKey = key;
    }
  }

  const residual = round2(100 - sum);
  if (residual !== 0) {
    shares[largestKey] = round2(shares[largestKey] + residual);
  }

  return shares;
}

async function parseRequestBody(
  req: SurveyRequest
): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; error: string }> {
  let raw: unknown = req.body;

  if (raw === undefined && typeof req.on === 'function') {
    try {
      raw = await new Promise<string>((resolve, reject) => {
        const chunks: string[] = [];
        let totalBytes = 0;
        let settled = false;

        req.on?.('data', (chunk: unknown) => {
          if (settled) return;
          const str =
            typeof chunk === 'string'
              ? chunk
              : chunk instanceof Uint8Array
                ? new TextDecoder().decode(chunk)
                : String(chunk);
          totalBytes += str.length;
          if (totalBytes > MAX_BODY_BYTES) {
            settled = true;
            reject(new Error('BODY_TOO_LARGE'));
            return;
          }
          chunks.push(str);
        });
        req.on?.('end', () => {
          if (!settled) {
            settled = true;
            resolve(chunks.join(''));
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
        return { ok: false, error: 'İstek boyutu izin verilen sınırı aşıyor.' };
      }
      return { ok: false, error: 'İstek gövdesi okunamadı.' };
    }
  }

  if (typeof raw === 'string') {
    if (raw.length > MAX_BODY_BYTES) {
      return { ok: false, error: 'İstek boyutu izin verilen sınırı aşıyor.' };
    }
    try {
      raw = JSON.parse(raw);
    } catch {
      return { ok: false, error: 'Geçersiz JSON formatı.' };
    }
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, error: 'JSON nesnesi bekleniyordu.' };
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
  setSecurityAndCorsHeaders(res);

  const method = (req.method ?? 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS');
    sendJson(res, 405, {
      ok: false,
      code: 'METHOD_NOT_ALLOWED',
      message: 'Yalnızca POST istekleri kabul edilir.',
    });
    return;
  }

  const parsed = await parseRequestBody(req);
  if (!parsed.ok) {
    sendJson(res, 400, {
      ok: false,
      code: 'INVALID_JSON',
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

  // Validate 9 expenditure group monthly TRY amounts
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
        'Anket kayıt deposu henüz yapılandırılmadı. Anonim JSON çıktınızı kopyalayıp GitHub üzerinden katkıda bulunabilirsiniz.',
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

  const now = new Date();
  const yearMonth = now.toISOString().slice(0, 7);
  // Truncate timestamp to UTC hour for privacy (prevents exact-second timing correlation)
  const submittedAt = `${now.toISOString().slice(0, 13)}:00:00Z`;
  const id = crypto.randomUUID();
  const shortId = id.slice(0, 8);
  const shares = normalizeShares(amounts, totalTry);

  const record: StoredSurveyResponse = {
    schema_version: 1,
    id,
    submitted_at: submittedAt,
    total_try: totalTry,
    shares,
    demographics: {
      campus: campusRes.value,
      housing: housingRes.value,
      degree: degreeRes.value,
      grade: gradeRes.value,
    },
  };

  const filePath = `data/survey/responses/${yearMonth}/${id}.json`;
  const apiUrl = `https://api.github.com/repos/${githubRepo}/contents/${filePath}`;
  const serialized = `${JSON.stringify(record, null, 2)}\n`;

  try {
    const ghRes = await fetch(apiUrl, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${githubToken}`,
        Accept: 'application/vnd.github+json',
        'Content-Type': 'application/json',
        'User-Agent': 'hacettepe-price-index-survey',
        'X-GitHub-Api-Version': '2022-11-28',
      },
      body: JSON.stringify({
        message: `chore(survey): add anonymous response ${shortId}`,
        content: toBase64Utf8(serialized),
        branch: githubBranch,
      }),
    });

    if (!ghRes.ok) {
      sendJson(res, 502, {
        ok: false,
        code: 'STORAGE_WRITE_FAILED',
        message:
          'Yanıtınız şu anda depoya kaydedilemedi. Lütfen biraz sonra tekrar deneyin veya anonim JSON çıktısını kopyalayın.',
      });
      return;
    }
  } catch {
    sendJson(res, 502, {
      ok: false,
      code: 'STORAGE_WRITE_FAILED',
      message:
        'Depo bağlantısı kurulurken bir sorun oluştu. Lütfen biraz sonra tekrar deneyin.',
    });
    return;
  }

  sendJson(res, 201, {
    ok: true,
    id,
    submitted_at: submittedAt,
    shares,
  });
}
