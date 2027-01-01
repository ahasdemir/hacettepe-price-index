#!/usr/bin/env node
/**
 * Build-time / pipeline precomputation of public aggregate index reports for HÜ-TÜFE.
 *
 * Computes both `student_budget` and `tuik_2026` profiles using `src/data/indexEngine.ts`,
 * strips all raw price observations / `allItems` / `group.items` via `serializePublicIndexReport`,
 * and writes compact static JSON payloads to `public/data/`:
 *  - `public/data/report-student_budget.json`
 *  - `public/data/report-tuik_2026.json`
 *  - `public/data/report-meta.json`
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_ROOT_DIR = path.resolve(__dirname, '..');
const PROFILES = ['student_budget', 'tuik_2026'];

function atomicWriteJson(filePath, payload) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const serialized = JSON.stringify(payload);
  const tmpPath = `${filePath}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');
  fs.renameSync(tmpPath, filePath);
  return Buffer.byteLength(serialized, 'utf8');
}

function assertNoRawItemLeak(serialized) {
  if ('allItems' in serialized) {
    throw new Error('Serialized public report unexpectedly contains allItems');
  }
  for (const group of serialized.groups ?? []) {
    if ('items' in group) {
      throw new Error(`Serialized group ${group.id} unexpectedly contains raw items`);
    }
  }
}

export async function precomputeReports(options = {}) {
  const rootDir = path.resolve(options.rootDir ?? DEFAULT_ROOT_DIR);
  const outDir = path.resolve(options.outDir ?? path.join(rootDir, 'public', 'data'));

  const viteServer = await createServer({
    root: rootDir,
    configFile: false,
    server: { middlewareMode: true, hmr: false },
    appType: 'custom',
    logLevel: 'error',
  });

  try {
    const engine = await viteServer.ssrLoadModule('/src/data/indexEngine.ts');
    const payloadMod = await viteServer.ssrLoadModule('/src/data/reportPayload.ts');

    const files = {};
    let metaSource = null;

    for (const profile of PROFILES) {
      const report = engine.computeIndexReport(profile);
      const serialized = payloadMod.serializePublicIndexReport(report);
      assertNoRawItemLeak(serialized);

      // Round-trip sanity check with the exact runtime parser/hydrator used by the browser
      const hydrated = payloadMod.parseAndHydratePublicReport(
        JSON.parse(JSON.stringify(serialized)),
        profile
      );
      if (hydrated.latestPeriod !== report.latestPeriod) {
        throw new Error(`Hydration mismatch for ${profile}`);
      }

      const fileName = `report-${profile}.json`;
      const filePath = path.join(outDir, fileName);
      const bytes = atomicWriteJson(filePath, serialized);
      files[fileName] = { path: filePath, bytes, latestPeriod: report.latestPeriod };

      if (profile === 'student_budget') {
        metaSource = report;
      }
    }

    const meta = payloadMod.buildReportMeta(metaSource);
    payloadMod.parseReportMeta(JSON.parse(JSON.stringify(meta)));
    const metaPath = path.join(outDir, 'report-meta.json');
    const metaBytes = atomicWriteJson(metaPath, meta);
    files['report-meta.json'] = {
      path: metaPath,
      bytes: metaBytes,
      latestPeriod: meta.latestPeriod,
    };

    return { outDir, files };
  } finally {
    await viteServer.close();
  }
}

export function parseCliArgs(argv) {
  let outDir = undefined;
  for (let i = 0; i < argv.length; i++) {
    if (argv[i] === '--out-dir' && argv[i + 1]) {
      outDir = argv[++i];
    }
  }
  return { outDir };
}

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  const args = parseCliArgs(process.argv.slice(2));
  precomputeReports(args)
    .then(({ outDir, files }) => {
      const summary = Object.entries(files)
        .map(([name, info]) => `${name} (${(info.bytes / 1024).toFixed(1)} kB)`)
        .join(', ');
      console.log(`[precompute-reports] Wrote ${summary} to ${path.relative(DEFAULT_ROOT_DIR, outDir) || outDir}`);
    })
    .catch((err) => {
      console.error('[precompute-reports] Failed:', err);
      process.exitCode = 1;
    });
}
