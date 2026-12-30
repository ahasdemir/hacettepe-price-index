import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  evaluateCollectionHealth,
  parseCliArgs as parseCollectCliArgs,
} from '../scripts/collect_prices.mjs';
import {
  CONSECUTIVE_DEGRADED_ALERT_DAYS,
  CONSECUTIVE_FAILURE_ALERT_DAYS,
  PERSISTENT_MISSING_SKU_DAYS,
  SNAPSHOT_STALE_DAYS,
  parseCliArgs as parseValidateCliArgs,
  validateSnapshots,
} from '../scripts/validate_data.mjs';

const execFileAsync = promisify(execFile);
const __dirname = resolve(fileURLToPath(new URL('.', import.meta.url)));
const REPO_ROOT = resolve(__dirname, '..');

const tempDirs: string[] = [];

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(async () => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    await rm(dir, { recursive: true, force: true });
  }
});

function makeAllFailedSources() {
  return {
    webtufe: { status: 'error', data: { error: 'ECONNREFUSED' } },
    cati_acik_bufe: { status: 'error', data: { error: 'timeout' } },
    atatepe_cafe: { status: 'blocked', data: { error: '403' } },
    hacettepe_sksdb: { status: 'error', data: { error: 'timeout' } },
    osym_fees: { status: 'error', data: { error: 'timeout' } },
    ofisgross: { status: 'blocked', data: { error: '403' } },
    sok_market: { status: 'error', data: { error: '502' } },
  };
}

function makeHealthySources(overrides: Record<string, unknown> = {}) {
  return {
    webtufe: {
      status: 'ok',
      data: {
        parser_mode: 'next_rsc_json',
        subgroup_monthly_series: {
          apparel: [1, 2, 3, 4, 5],
          alctob: [1, 2, 3, 4],
          comms: [1, 2, 3],
        },
      },
    },
    cati_acik_bufe: { status: 'ok', data: { meal_100g_try: 65 } },
    atatepe_cafe: { status: 'ok', data: {} },
    hacettepe_sksdb: { status: 'ok', data: {} },
    osym_fees: {
      status: 'ok',
      data: { guides: [{ id: 'yks' }], registry_item_count: 6 },
    },
    ofisgross: { status: 'ok', data: {} },
    sok_market: { status: 'ok', data: { missing_tracked_ids: [] } },
    ...overrides,
  };
}

describe('Issue #15: Collector health gate & CLI arguments (collect_prices.mjs)', () => {
  it('flags total failure (7/7 error/blocked) as unhealthy and refuses snapshot persistence', () => {
    const health = evaluateCollectionHealth(makeAllFailedSources(), {
      date: '2026-12-30',
      timestampUtc: '2026-12-30T07:00:00.000Z',
    });

    expect(health.healthy).toBe(false);
    expect(health.total_failure).toBe(true);
    expect(health.should_persist_snapshot).toBe(false);
    expect(health.critical_both_failed).toBe(true);
    expect(health.summary).toEqual({ ok: 0, partial: 0, blocked: 2, error: 5 });
    expect(health.fatal_reasons.length).toBeGreaterThanOrEqual(2);
  });

  it('flags critical-source joint outage (webtufe + sok_market both failed) even if other sources are ok', () => {
    const health = evaluateCollectionHealth(
      makeHealthySources({
        webtufe: { status: 'error', data: {} },
        sok_market: { status: 'blocked', data: {} },
      }) as Record<string, { status?: string }>,
      { date: '2026-12-30' }
    );

    expect(health.healthy).toBe(false);
    expect(health.total_failure).toBe(false);
    expect(health.should_persist_snapshot).toBe(true);
    expect(health.critical_both_failed).toBe(true);
    expect(health.fatal_reasons.join(' ')).toMatch(/webtufe \+ sok_market/i);
  });

  it('flags runs with 0 ok sources (only partial + error) as unhealthy while preserving partial snapshot data', () => {
    const health = evaluateCollectionHealth(
      {
        webtufe: { status: 'partial' },
        sok_market: { status: 'partial' },
        ofisgross: { status: 'error' },
      },
      { date: '2026-12-30' }
    );

    expect(health.healthy).toBe(false);
    expect(health.total_failure).toBe(false);
    expect(health.should_persist_snapshot).toBe(true);
    expect(health.fatal_reasons.join(' ')).toMatch(/Hiçbir kaynak 'ok' dönmedi/i);
  });

  it('accepts normal runs where sok_market is partial and other sources are ok', () => {
    const health = evaluateCollectionHealth(
      makeHealthySources({
        sok_market: { status: 'partial', data: { missing_tracked_ids: ['sok_mis_beyaz_peynir_500g'] } },
      }) as Record<string, { status?: string }>,
      { date: '2026-12-30' }
    );

    expect(health.healthy).toBe(true);
    expect(health.total_failure).toBe(false);
    expect(health.should_persist_snapshot).toBe(true);
    expect(health.fatal_reasons).toHaveLength(0);
    expect(health.ok_sources).toHaveLength(6);
    expect(health.partial_sources).toEqual(['sok_market']);
  });

  it('parses --health-report-json, --allow-unhealthy, --dry-run, and --out CLI flags', () => {
    const parsed = parseCollectCliArgs([
      '--dry-run',
      '--out',
      'tmp/snaps.json',
      '--health-report-json',
      'tmp/health.json',
      '--allow-unhealthy',
    ]);
    expect(parsed.dryRun).toBe(true);
    expect(parsed.allowUnhealthy).toBe(true);
    expect(parsed.outputPath).toMatch(/tmp\/snaps\.json$/);
    expect(parsed.healthReportPath).toMatch(/tmp\/health\.json$/);
  });
});

describe('Issue #15: validateSnapshots — total failure rejection, stale masking, html_fallback & health alerts', () => {
  it('rejects a 7/7 error/blocked snapshot instead of silently passing with ageDays=0', () => {
    const allErrorDoc = {
      schema_version: 1,
      runs: [{ date: '2026-12-25', sources: makeAllFailedSources() }],
    };

    expect(() =>
      validateSnapshots(allErrorDoc, { now: new Date('2026-12-25T12:00:00Z') })
    ).toThrow(/kullanılabilir \(ok\/partial\) kaynak içeren hiç koşu yok/i);
  });

  it('prevents trailing all-failed runs from masking dataset staleness and fails --strict-freshness', () => {
    const doc = {
      schema_version: 1,
      runs: [
        { date: '2026-12-01', sources: makeHealthySources() },
        { date: '2026-12-25', sources: makeAllFailedSources() },
      ],
    };

    const now = new Date('2026-12-25T12:00:00Z');
    const res = validateSnapshots(doc, { now });

    expect(res.latestDate).toBe('2026-12-25');
    expect(res.lastHealthyDate).toBe('2026-12-01');
    expect(res.ageDays).toBe(24);
    expect(res.latestRunAllFailed).toBe(true);
    expect(res.alerts.some((a) => a.kind === 'total_failure')).toBe(true);
    expect(res.alerts.some((a) => a.kind === 'snapshot_stale')).toBe(true);

    expect(() =>
      validateSnapshots(doc, { now, strictFreshness: true })
    ).toThrow(/--strict-freshness/i);
  });

  it('allows webtufe html_fallback runs (empty or null subgroup_monthly_series) without bricking CI', () => {
    const fallbackWithEmpty = {
      schema_version: 1,
      runs: [
        {
          date: '2026-12-25',
          sources: makeHealthySources({
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'html_fallback',
                subgroup_monthly_series: { apparel: [], alctob: [], comms: [] },
              },
            },
          }),
        },
      ],
    };
    const fallbackWithNull = {
      schema_version: 1,
      runs: [
        {
          date: '2026-12-25',
          sources: makeHealthySources({
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'html_fallback',
                subgroup_monthly_series: null,
              },
            },
          }),
        },
      ],
    };

    expect(() =>
      validateSnapshots(fallbackWithEmpty, { now: new Date('2026-12-25T12:00:00Z') })
    ).not.toThrow();
    expect(() =>
      validateSnapshots(fallbackWithNull, { now: new Date('2026-12-25T12:00:00Z') })
    ).not.toThrow();

    // next_rsc_json with incomplete subgroup series must STILL fail
    const brokenRsc = {
      schema_version: 1,
      runs: [
        {
          date: '2026-12-25',
          sources: makeHealthySources({
            webtufe: {
              status: 'ok',
              data: {
                parser_mode: 'next_rsc_json',
                subgroup_monthly_series: { apparel: [1, 2], alctob: [1, 2, 3, 4] },
              },
            },
          }),
        },
      ],
    };
    expect(() =>
      validateSnapshots(brokenRsc, { now: new Date('2026-12-25T12:00:00Z') })
    ).toThrow(/apparel subgroup series missing/i);
  });

  it('tracks consecutive source failures, consecutive degraded runs, and persistent missing SKUs', () => {
    const runs = Array.from({ length: PERSISTENT_MISSING_SKU_DAYS }, (_, idx) => {
      const day = String(10 + idx).padStart(2, '0');
      const ofisStatus =
        idx >= PERSISTENT_MISSING_SKU_DAYS - CONSECUTIVE_FAILURE_ALERT_DAYS ? 'blocked' : 'ok';
      return {
        date: `2026-12-${day}`,
        sources: makeHealthySources({
          ofisgross: { status: ofisStatus, data: {} },
          sok_market: {
            status: 'partial',
            data: { missing_tracked_ids: ['sok_anadolu_kirmizi_mercimek_1kg'] },
          },
        }),
      };
    });

    const res = validateSnapshots(
      { schema_version: 1, runs },
      { now: new Date('2026-12-16T12:00:00Z') }
    );

    expect(res.sourceHealth.ofisgross.consecutiveFailures).toBe(CONSECUTIVE_FAILURE_ALERT_DAYS);
    expect(res.sourceHealth.sok_market.consecutiveDegraded).toBe(PERSISTENT_MISSING_SKU_DAYS);
    expect(res.sourceHealth.sok_market.persistentMissingSkus).toEqual([
      { sku: 'sok_anadolu_kirmizi_mercimek_1kg', streak: PERSISTENT_MISSING_SKU_DAYS },
    ]);

    expect(
      res.alerts.some(
        (a) => a.kind === 'consecutive_failures' && a.source === 'ofisgross' && a.severity === 'critical'
      )
    ).toBe(true);
    expect(
      res.alerts.some(
        (a) =>
          a.kind === 'consecutive_degraded' &&
          a.source === 'sok_market' &&
          a.details?.consecutiveDegraded >= CONSECUTIVE_DEGRADED_ALERT_DAYS
      )
    ).toBe(true);
    expect(
      res.alerts.some(
        (a) => a.kind === 'persistent_missing_sku' && a.source === 'sok_market'
      )
    ).toBe(true);
  });

  it('enforces per-source critical staleness under strictFreshness even when non-critical sources stay ok', () => {
    const doc = {
      schema_version: 1,
      runs: [
        { date: '2026-12-01', sources: makeHealthySources() },
        {
          date: '2026-12-20',
          sources: makeHealthySources({
            webtufe: { status: 'error', data: { error: '503' } },
          }),
        },
      ],
    };

    const now = new Date('2026-12-20T12:00:00Z');
    const res = validateSnapshots(doc, { now });
    expect(res.ageDays).toBe(0); // overall run still had ok sources
    expect(res.sourceHealth.webtufe.staleDays).toBe(19);
    expect(res.sourceHealth.webtufe.staleDays).toBeGreaterThan(SNAPSHOT_STALE_DAYS);
    expect(
      res.alerts.some((a) => a.kind === 'source_stale' && a.source === 'webtufe')
    ).toBe(true);

    expect(() =>
      validateSnapshots(doc, { now, strictFreshness: true })
    ).toThrow(/kritik kaynak webtufe 19 gündür bayat/i);
  });

  it('parses CLI flags and emits --health-report-json on live repository data', async () => {
    const parsed = parseValidateCliArgs([
      '--strict-freshness',
      '--health-report-json',
      'tmp/val-health.json',
    ]);
    expect(parsed.strictFreshness).toBe(true);
    expect(parsed.healthReportPath).toMatch(/tmp\/val-health\.json$/);

    const dir = await makeTempDir('hpi-val-health-');
    const reportPath = join(dir, 'validate-health.json');
    const { stdout } = await execFileAsync(process.execPath, [
      resolve(REPO_ROOT, 'scripts/validate_data.mjs'),
      '--strict-freshness',
      '--health-report-json',
      reportPath,
    ]);
    expect(stdout).toContain('[validate_data] OK');

    const report = JSON.parse(await readFile(reportPath, 'utf8'));
    expect(report.strict_freshness).toBe(true);
    expect(report.latest_run_all_failed).toBe(false);
    expect(report.source_health.webtufe.latestStatus).toBe('ok');
    expect(Array.isArray(report.alerts)).toBe(true);
  });
});
