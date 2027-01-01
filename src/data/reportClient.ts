import type { PublicIndexReport, ReportMeta, WeightProfileId } from '../types';
import {
  buildReportMeta,
  parseAndHydratePublicReport,
  parseReportMeta,
} from './reportPayload';

const reportCache = new Map<WeightProfileId, PublicIndexReport>();
const reportInflight = new Map<WeightProfileId, Promise<PublicIndexReport>>();
let metaCache: ReportMeta | null = null;
let metaInflight: Promise<ReportMeta> | null = null;

function resolvePublicBase(): string {
  const meta = import.meta as ImportMeta & { env?: { BASE_URL?: string } };
  const base = meta.env?.BASE_URL ?? '/';
  return base.endsWith('/') ? base : `${base}/`;
}

export function getPublicReportUrl(profile: WeightProfileId): string {
  return `${resolvePublicBase()}data/report-${profile}.json`;
}

export function getReportMetaUrl(): string {
  return `${resolvePublicBase()}data/report-meta.json`;
}

export function getCachedPublicReport(profile: WeightProfileId): PublicIndexReport | null {
  return reportCache.get(profile) ?? null;
}

export function getCachedReportMeta(): ReportMeta | null {
  if (metaCache) return metaCache;
  const cachedReport =
    reportCache.get('student_budget') ?? reportCache.get('tuik_2026') ?? null;
  if (cachedReport) {
    metaCache = buildReportMeta(cachedReport);
    return metaCache;
  }
  return null;
}

async function fetchJson(url: string): Promise<unknown> {
  const response = await fetch(url, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`Rapor verisi yüklenemedi (${response.status} ${url})`);
  }
  return response.json();
}

export function loadPublicReport(profile: WeightProfileId): Promise<PublicIndexReport> {
  const cached = reportCache.get(profile);
  if (cached) {
    return Promise.resolve(cached);
  }
  const inflight = reportInflight.get(profile);
  if (inflight) {
    return inflight;
  }

  const promise = fetchJson(getPublicReportUrl(profile))
    .then((raw) => {
      const hydrated = parseAndHydratePublicReport(raw, profile);
      reportCache.set(profile, hydrated);
      if (!metaCache) {
        metaCache = buildReportMeta(hydrated);
      }
      return hydrated;
    })
    .finally(() => {
      reportInflight.delete(profile);
    });

  reportInflight.set(profile, promise);
  return promise;
}

export function loadReportMeta(): Promise<ReportMeta> {
  const cached = getCachedReportMeta();
  if (cached) {
    return Promise.resolve(cached);
  }
  if (metaInflight) {
    return metaInflight;
  }

  const promise = fetchJson(getReportMetaUrl())
    .then((raw) => {
      const parsed = parseReportMeta(raw);
      metaCache = parsed;
      return parsed;
    })
    .finally(() => {
      metaInflight = null;
    });

  metaInflight = promise;
  return promise;
}

export function prefetchPublicReport(profile: WeightProfileId): void {
  if (reportCache.has(profile) || reportInflight.has(profile)) return;
  void loadPublicReport(profile).catch(() => {
    // Prefetch failures are non-fatal; explicit route loads will surface errors if needed.
  });
}

export function resetReportClientCache(): void {
  reportCache.clear();
  reportInflight.clear();
  metaCache = null;
  metaInflight = null;
}
