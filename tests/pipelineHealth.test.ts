import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { afterEach, describe, expect, it } from 'vitest';

import {
  computeSourceSyncStatus,
  evaluateCollectionHealth,
  parseCliArgs as parseCollectCliArgs,
  upsertRun,
} from '../scripts/collect_prices.mjs';
import {
  CONSECUTIVE_CRITICAL_DEGRADED_DAYS,
  CONSECUTIVE_DEGRADED_ALERT_DAYS,
  CONSECUTIVE_FAILURE_ALERT_DAYS,
  PERSISTENT_MISSING_SKU_DAYS,
  SNAPSHOT_STALE_DAYS,
  SURVEY_GROUPS,
  parseCliArgs as parseValidateCliArgs,
  validateSnapshots,
  validateSurveyWeights,
} from '../scripts/validate_data.mjs';
import { SURVEY_GROUPS as CANONICAL_SURVEY_GROUPS } from '../shared/surveyContract';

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
    expect(typeof report.critical_alert_count).toBe('number');
    expect(typeof report.warning_alert_count).toBe('number');
  });

  it('derives dynamic sync_status from actual source health (partial -> partial_sync, blocked, error) and updates on merge', () => {
    const dynamic = computeSourceSyncStatus({
      webtufe: { status: 'ok' },
      sok_market: { status: 'partial' },
      ofisgross: { status: 'blocked' },
      atatepe_cafe: { status: 'error' },
      osym_fees: { status: 'partial' },
      hacettepe_sksdb: { status: 'ok' },
    });
    expect(dynamic).toEqual({
      webtufe: 'synced',
      cati_acik_bufe: 'not_run',
      atatepe_cafe: 'sync_error',
      hacettepe_sksdb: 'partial_sync_atletik_tariff',
      osym_fees: 'partial_audit',
      ofisgross: 'blocked',
      sok_market: 'partial_sync',
      professional_exams: 'not_run',
    });

    // When same-day merge upgrades partial + partial -> ok, upsertRun updates sync_status to 'synced'
    const store = {
      schema_version: 1,
      max_runs: 10,
      last_updated_utc: null,
      runs: [
        {
          date: '2026-12-31',
          timestamp_utc: '2026-12-31T07:00:00Z',
          sources: {
            sok_market: {
              status: 'partial',
              data: { tracked_items: { a: { price_try: 10 } }, tracked_total: 2, missing_tracked_ids: ['b'] },
            },
          },
        },
      ],
    };
    const merged = upsertRun(store, {
      date: '2026-12-31',
      timestamp_utc: '2026-12-31T12:00:00Z',
      sources: {
        sok_market: {
          status: 'partial',
          data: { tracked_items: { b: { price_try: 20 } }, tracked_total: 2, missing_tracked_ids: ['a'] },
        },
      },
    });
    expect(merged.store.runs[0].sources.sok_market.status).toBe('ok');
    expect(merged.store.runs[0].sync_status.sok_market).toBe('synced');
  });

  it('escalates consecutive_degraded on critical source (sok_market) to severity=critical at threshold and validates survey rules SSOT', () => {
    const runs = Array.from({ length: CONSECUTIVE_CRITICAL_DEGRADED_DAYS }, (_, idx) => {
      const day = String(10 + idx).padStart(2, '0');
      return {
        date: `2026-12-${day}`,
        sources: makeHealthySources({
          sok_market: {
            status: 'partial',
            data: { missing_tracked_ids: [`sku_${idx}`] },
          },
        }),
      };
    });

    const res = validateSnapshots(
      { schema_version: 1, runs },
      { now: new Date('2026-12-17T12:00:00Z') }
    );
    const sokAlert = res.alerts.find(
      (a) => a.kind === 'consecutive_degraded' && a.source === 'sok_market'
    );
    expect(sokAlert).toBeDefined();
    expect(sokAlert?.severity).toBe('critical');
    expect(sokAlert?.details?.isCriticalSource).toBe(true);

    // SSOT consistency with shared/surveyContract + weight_effective_from validation
    expect(SURVEY_GROUPS).toEqual([...CANONICAL_SURVEY_GROUPS]);
    expect(() =>
      validateSurveyWeights({
        schema_version: 1,
        status: 'collecting',
        response_count: 8,
        min_responses: 50,
        weight_effective_from: '2027-01',
        weights: null,
      })
    ).not.toThrow();
    expect(() =>
      validateSurveyWeights({
        schema_version: 1,
        status: 'collecting',
        response_count: 8,
        min_responses: 50,
        weight_effective_from: 'bad-period',
        weights: null,
      })
    ).toThrow(/weight_effective_from/);
  });

  it('distinguishes rotating verified stockouts (ok) from persistent single-SKU stockouts and genuine partial degradation (Issue #49)', () => {
    // 1) 10 consecutive runs with rotating 1-SKU verified store stockouts (collector status='ok'):
    //    must NOT fire consecutive_degraded or persistent_missing_sku
    const rotatingSkus = [
      'sok_anadolu_kirmizi_mercimek_1kg',
      'sok_mis_beyaz_peynir_500g',
      'sok_domates_kg',
      'sok_patates_kg',
    ];
    const rotatingRuns = Array.from({ length: 10 }, (_, idx) => {
      const day = String(10 + idx).padStart(2, '0');
      const sku = rotatingSkus[idx % rotatingSkus.length];
      return {
        date: `2026-12-${day}`,
        sources: makeHealthySources({
          sok_market: {
            status: 'ok',
            data: {
              tracked_matched: 23,
              tracked_total: 24,
              missing_tracked_ids: [sku],
              out_of_stock_tracked_ids: [sku],
              unexplained_missing_tracked_ids: [],
            },
          },
        }),
      };
    });
    const rotatingRes = validateSnapshots(
      { schema_version: 1, runs: rotatingRuns },
      { now: new Date('2026-12-20T12:00:00Z') }
    );
    expect(rotatingRes.sourceHealth.sok_market.consecutiveDegraded).toBe(0);
    expect(rotatingRes.sourceHealth.sok_market.latestOutOfStockIds).toHaveLength(1);
    expect(rotatingRes.sourceHealth.sok_market.latestUnexplainedMissingIds).toEqual([]);
    expect(rotatingRes.alerts.filter((a) => a.source === 'sok_market')).toEqual([]);

    // 2) Same SKU verified out-of-stock across PERSISTENT_MISSING_SKU_DAYS (7) 'ok' runs:
    //    still triggers persistent_missing_sku warning so discontinued items are never hidden
    const persistentOosRuns = Array.from({ length: PERSISTENT_MISSING_SKU_DAYS }, (_, idx) => {
      const day = String(10 + idx).padStart(2, '0');
      return {
        date: `2026-12-${day}`,
        sources: makeHealthySources({
          sok_market: {
            status: 'ok',
            data: {
              tracked_matched: 23,
              tracked_total: 24,
              missing_tracked_ids: ['sok_pilic_bonfile_kg'],
              out_of_stock_tracked_ids: ['sok_pilic_bonfile_kg'],
              unexplained_missing_tracked_ids: [],
            },
          },
        }),
      };
    });
    const persistentOosRes = validateSnapshots(
      { schema_version: 1, runs: persistentOosRuns },
      { now: new Date('2026-12-17T12:00:00Z') }
    );
    expect(persistentOosRes.sourceHealth.sok_market.consecutiveDegraded).toBe(0);
    const persistAlert = persistentOosRes.alerts.find(
      (a) => a.kind === 'persistent_missing_sku' && a.source === 'sok_market'
    );
    expect(persistAlert).toBeDefined();
    expect(persistAlert?.severity).toBe('warning');
    expect(persistAlert?.details?.outOfStockSkus).toEqual(['sok_pilic_bonfile_kg']);

    // 3) Genuine partial degradation (unexplained missing SKU) across 3 runs still alerts with breakdown
    const degradedRuns = Array.from({ length: CONSECUTIVE_DEGRADED_ALERT_DAYS }, (_, idx) => {
      const day = String(20 + idx).padStart(2, '0');
      return {
        date: `2026-12-${day}`,
        sources: makeHealthySources({
          sok_market: {
            status: 'partial',
            data: {
              tracked_matched: 23,
              tracked_total: 24,
              missing_tracked_ids: ['sok_pilic_bonfile_kg'],
              out_of_stock_tracked_ids: [],
              unexplained_missing_tracked_ids: ['sok_pilic_bonfile_kg'],
            },
          },
        }),
      };
    });
    const degradedRes = validateSnapshots(
      { schema_version: 1, runs: degradedRuns },
      { now: new Date('2026-12-23T12:00:00Z') }
    );
    const degAlert = degradedRes.alerts.find(
      (a) => a.kind === 'consecutive_degraded' && a.source === 'sok_market'
    );
    expect(degAlert).toBeDefined();
    expect(degAlert?.details?.trackedMatched).toBe(23);
    expect(degAlert?.details?.trackedTotal).toBe(24);
    expect(degAlert?.details?.unexplainedMissingTrackedIds).toEqual(['sok_pilic_bonfile_kg']);
    expect(degAlert?.details?.outOfStockTrackedIds).toEqual([]);
  });
});
