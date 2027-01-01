/**
 * Shared numeric rounding and atomic file I/O utilities for pipeline scripts.
 *
 * Used by `scripts/collect_prices.mjs`, `scripts/sync_snapshots_to_prices.mjs`,
 * `scripts/aggregate_survey_weights.mjs`, and `scripts/validate_data.mjs`.
 */

import { copyFileSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

/**
 * Rounds a finite number to 2 decimal places.
 * @param {number} value
 * @returns {number}
 */
export function round2(value) {
  return Math.round(value * 100) / 100;
}

/**
 * Rounds a finite number to 4 decimal places.
 * @param {number} value
 * @returns {number}
 */
export function round4(value) {
  return Math.round(value * 10000) / 10000;
}

/**
 * Atomically writes UTF-8 text to `filePath` via a sibling temporary file + `renameSync`.
 * Optionally maintains a `.bak` copy during replacement so interrupted runs never leave
 * a half-written target file.
 *
 * @param {string} filePath
 * @param {string} content
 * @param {{ backup?: boolean }} [options]
 */
export function writeTextAtomic(filePath, content, { backup = true } = {}) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = resolve(dir, `.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`);

  try {
    writeFileSync(tmpPath, content, 'utf8');
    if (backup) {
      try {
        copyFileSync(filePath, `${filePath}.bak`);
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
      }
    }
    renameSync(tmpPath, filePath);
    if (backup) {
      try {
        unlinkSync(`${filePath}.bak`);
      } catch {
        // Backup file may not exist
      }
    }
  } catch (err) {
    try {
      unlinkSync(tmpPath);
    } catch {
      // Temp file may not have been created
    }
    throw new Error(`Atomik yazma başarısız (${filePath}): ${err?.message || String(err)}`);
  }
}

/**
 * Serializes `data` as pretty JSON (2-space indent + trailing newline), validates
 * round-trip parsability, and atomically replaces `filePath`.
 *
 * @param {string} filePath
 * @param {unknown} data
 * @param {{ backup?: boolean }} [options]
 */
export function writeJsonAtomic(filePath, data, { backup = true } = {}) {
  const payload = `${JSON.stringify(data, null, 2)}\n`;
  JSON.parse(payload);
  writeTextAtomic(filePath, payload, { backup });
}

/**
 * Loads the canonical single-source-of-truth survey business rules from
 * `shared/survey_rules.json` (Node 20+ ESM compatible without import assertions).
 */
export const SURVEY_RULES = Object.freeze(
  JSON.parse(readFileSync(new URL('../../shared/survey_rules.json', import.meta.url), 'utf8'))
);
