import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseCliArgs, precomputeReports } from '../scripts/precompute_reports.mjs';
import { computeIndexReport } from '../src/data/indexEngine';
import { buildMonthlyReport, listMonthlyReports } from '../src/data/monthlyReport';
import {
  getCachedPublicReport,
  getCachedReportMeta,
  getPublicReportUrl,
  getReportMetaUrl,
  loadPublicReport,
  loadReportMeta,
  prefetchPublicReport,
  resetReportClientCache,
} from '../src/data/reportClient';
import {
  buildReportMeta,
  parseAndHydratePublicReport,
  parseReportMeta,
  REPORT_SCHEMA_VERSION,
  serializePublicIndexReport,
} from '../src/data/reportPayload';
import type { WeightProfileId } from '../src/types';

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

beforeEach(() => {
  resetReportClientCache();
});

afterEach(async () => {
  resetReportClientCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

describe('reportPayload serialization & hydration', () => {
  it.each<WeightProfileId>(['student_budget', 'tuik_2026'])(
    'strips raw price series and round-trips %s with full numerical fidelity',
    (profile) => {
      const full = computeIndexReport(profile);
      const serialized = serializePublicIndexReport(full);
      const jsonText = JSON.stringify(serialized);

      // Must never leak raw price series, observations, or redundant derived maps
      expect('allItems' in serialized).toBe(false);
      expect('pendingBaselineCount' in serialized).toBe(false);
      expect('allSubgroups' in serialized).toBe(false);
      expect('periods' in serialized).toBe(false);
      expect('latestHeadline' in serialized).toBe(false);
      expect('previousHeadline' in serialized).toBe(false);
      expect(jsonText).not.toContain('kira_yasamkent_m2');
      expect(jsonText).not.toContain('displayObservations');

      for (const group of serialized.groups) {
        expect('items' in group).toBe(false);
        expect('monthlyMoM' in group).toBe(false);
        expect('monthlyYoY' in group).toBe(false);
      }

      // Editorial summaries are scoped strictly to the active profile
      const otherProfile: WeightProfileId =
        profile === 'student_budget' ? 'tuik_2026' : 'student_budget';
      if (serialized.editorialMonthlySummaries) {
        for (const entry of Object.values(serialized.editorialMonthlySummaries)) {
          expect(entry[otherProfile]).toBeUndefined();
        }
      }

      // Round-trip through JSON + runtime hydrator matches full engine report
      const hydrated = parseAndHydratePublicReport(JSON.parse(jsonText), profile);
      expect(hydrated.weightProfile).toBe(profile);
      expect(hydrated.latestPeriod).toBe(full.latestPeriod);
      expect(hydrated.latestIndex).toBe(full.latestIndex);
      expect(hydrated.cumulativeChange).toBe(full.cumulativeChange);
      expect(hydrated.periods).toEqual(full.periods);
      expect(hydrated.latestHeadline).toEqual(full.latestHeadline);
      expect(hydrated.previousHeadline).toEqual(full.previousHeadline);
      expect(hydrated.allSubgroups).toHaveLength(full.allSubgroups.length);
      expect(hydrated.totalSubgroupCount).toBe(full.totalSubgroupCount);
      expect(hydrated.chainLinkYears).toEqual(full.chainLinkYears);
      expect(hydrated.groups.map((g) => g.chainLinkYears)).toEqual(
        full.groups.map((g) => g.chainLinkYears)
      );
      expect(hydrated.coveredTuikWeightTotal).toBe(full.coveredTuikWeightTotal);
      expect(hydrated.excludedTuikGroups).toEqual(full.excludedTuikGroups);

      // Monthly bulletin generation on hydrated public report matches full engine report
      expect(listMonthlyReports(hydrated)).toEqual(listMonthlyReports(full));
      expect(buildMonthlyReport(hydrated, '2026-11')).toEqual(
        buildMonthlyReport(full, '2026-11')
      );
    }
  );

  it('rejects malformed precomputed report payloads with clear errors', () => {
    const valid = serializePublicIndexReport(computeIndexReport('student_budget'));

    expect(() => parseAndHydratePublicReport(null)).toThrow(/JSON object/i);
    expect(() =>
      parseAndHydratePublicReport({ ...valid, schemaVersion: 99 })
    ).toThrow(/schemaVersion/i);
    expect(() =>
      parseAndHydratePublicReport({ ...valid, weightProfile: 'unknown' })
    ).toThrow(/weightProfile/i);
    expect(() =>
      parseAndHydratePublicReport(valid, 'tuik_2026')
    ).toThrow(/mismatch/i);
    expect(() =>
      parseAndHydratePublicReport({ ...valid, displayStartPeriod: '2024-01' })
    ).toThrow(/period bounds/i);
    expect(() =>
      parseAndHydratePublicReport({ ...valid, headlineSeries: [] })
    ).toThrow(/headlineSeries/i);
    expect(() =>
      parseAndHydratePublicReport({ ...valid, groups: [] })
    ).toThrow(/groups/i);
    expect(() =>
      parseAndHydratePublicReport({
        ...valid,
        groups: valid.groups.map((g, idx) =>
          idx === 0 ? { ...g, chainLinkYears: undefined } : g
        ),
      })
    ).toThrow(/groups/i);
    expect(() =>
      parseAndHydratePublicReport({ ...valid, coveredTuikWeightTotal: 'bad' })
    ).toThrow(/metadata or quality/i);
  });

  it('serializes and validates lightweight ReportMeta payloads', () => {
    const full = computeIndexReport('student_budget');
    const meta = buildReportMeta(full);
    const parsed = parseReportMeta(JSON.parse(JSON.stringify(meta)));

    expect(parsed.schemaVersion).toBe(REPORT_SCHEMA_VERSION);
    expect(parsed.latestPeriod).toBe(full.latestPeriod);
    expect(parsed.lastDataUpdated).toBe(full.lastDataUpdated);
    expect(parsed.weightSource).toEqual(full.weightSource);
    expect(parsed.coveredTuikWeightTotal).toBe(full.coveredTuikWeightTotal);
    expect(parsed.groups).toHaveLength(9);

    expect(() => parseReportMeta(null)).toThrow(/JSON object/i);
    expect(() => parseReportMeta({ ...meta, schemaVersion: 2 })).toThrow(/schemaVersion/i);
    expect(() => parseReportMeta({ ...meta, groups: [] })).toThrow(/Invalid report metadata/i);
  });
});

describe('reportClient runtime fetching & caching', () => {
  const studentPayload = serializePublicIndexReport(computeIndexReport('student_budget'));
  const tuikPayload = serializePublicIndexReport(computeIndexReport('tuik_2026'));
  const metaPayload = buildReportMeta(computeIndexReport('student_budget'));

  it('builds public URLs, caches loaded reports, deduplicates concurrent fetches, and derives meta', async () => {
    expect(getPublicReportUrl('student_budget')).toBe('/data/report-student_budget.json');
    expect(getPublicReportUrl('tuik_2026')).toBe('/data/report-tuik_2026.json');
    expect(getReportMetaUrl()).toBe('/data/report-meta.json');

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => studentPayload,
    });
    vi.stubGlobal('fetch', fetchMock);

    expect(getCachedPublicReport('student_budget')).toBeNull();
    expect(getCachedReportMeta()).toBeNull();

    // Concurrent calls share a single inflight request
    const [r1, r2] = await Promise.all([
      loadPublicReport('student_budget'),
      loadPublicReport('student_budget'),
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(r1).toBe(r2);
    expect(getCachedPublicReport('student_budget')).toBe(r1);

    // Subsequent load hits cache
    const r3 = await loadPublicReport('student_budget');
    expect(r3).toBe(r1);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // ReportMeta is derived from cached report with zero extra fetch
    const meta = await loadReportMeta();
    expect(meta.latestPeriod).toBe(r1.latestPeriod);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('fetches report-meta.json directly when no full report is cached and deduplicates concurrent meta calls', async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => metaPayload,
    });
    vi.stubGlobal('fetch', fetchMock);

    const [m1, m2] = await Promise.all([loadReportMeta(), loadReportMeta()]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(m1).toEqual(m2);
    expect(getCachedReportMeta()).toEqual(m1);
  });

  it('surfaces HTTP errors cleanly and allows retry after failure', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) })
      .mockResolvedValueOnce({ ok: true, status: 200, json: async () => tuikPayload });
    vi.stubGlobal('fetch', fetchMock);

    await expect(loadPublicReport('tuik_2026')).rejects.toThrow(/503/);
    expect(getCachedPublicReport('tuik_2026')).toBeNull();

    const recovered = await loadPublicReport('tuik_2026');
    expect(recovered.weightProfile).toBe('tuik_2026');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('handles prefetchPublicReport silently on failure and avoids duplicate fetches', async () => {
    const fetchMock = vi.fn().mockRejectedValue(new Error('offline'));
    vi.stubGlobal('fetch', fetchMock);

    prefetchPublicReport('tuik_2026');
    prefetchPublicReport('tuik_2026'); // ignored while inflight
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe('scripts/precompute_reports.mjs', () => {
  it('parses --out-dir CLI arguments', () => {
    expect(parseCliArgs([])).toEqual({ outDir: undefined });
    expect(parseCliArgs(['--out-dir', '/tmp/custom-out'])).toEqual({
      outDir: '/tmp/custom-out',
    });
  });

  it('precomputes both profile JSONs and report-meta.json without raw item data', async () => {
    const outDir = await makeTempDir('hutufe-precompute-');
    const result = await precomputeReports({ outDir });

    expect(Object.keys(result.files).sort()).toEqual([
      'report-meta.json',
      'report-student_budget.json',
      'report-tuik_2026.json',
    ]);

    const studentText = await readFile(join(outDir, 'report-student_budget.json'), 'utf8');
    const tuikText = await readFile(join(outDir, 'report-tuik_2026.json'), 'utf8');
    const metaText = await readFile(join(outDir, 'report-meta.json'), 'utf8');

    expect(studentText).not.toContain('allItems');
    expect(studentText).not.toContain('kira_yasamkent_m2');
    expect(tuikText).not.toContain('allItems');
    expect(tuikText).not.toContain('kira_yasamkent_m2');

    const studentHydrated = parseAndHydratePublicReport(
      JSON.parse(studentText),
      'student_budget'
    );
    const tuikHydrated = parseAndHydratePublicReport(JSON.parse(tuikText), 'tuik_2026');
    const metaParsed = parseReportMeta(JSON.parse(metaText));

    expect(studentHydrated.groups).toHaveLength(9);
    expect(tuikHydrated.groups).toHaveLength(9);
    expect(metaParsed.groups).toHaveLength(9);
    expect(metaParsed.latestPeriod).toBe(studentHydrated.latestPeriod);
  });
});
