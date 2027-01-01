/**
 * Single-source-of-truth numeric rounding, Hamilton largest-remainder
 * normalization, and share-allocation helpers shared across frontend (`src/`),
 * serverless API (`api/`), and Node.js data scripts (`scripts/`).
 *
 * Pure zero-dependency ESM (browser, Node 20+, Vite, Vitest, Vercel).
 */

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
 * Largest-remainder (Hamilton) normalization in basis points so rounded
 * 2-decimal weights sum to exact 100.00.
 *
 * Returns an array of zeros of the same length when `rawWeights` is empty or
 * sums to <= 0.
 *
 * @param {readonly number[]} rawWeights
 * @returns {number[]}
 */
export function normalizeHamiltonTo100(rawWeights) {
  if (rawWeights.length === 0) return [];
  const total = rawWeights.reduce((sum, w) => sum + w, 0);
  if (!Number.isFinite(total) || total <= 0) {
    return rawWeights.map(() => 0);
  }

  const scaled = rawWeights.map((w, idx) => {
    const exactBasisPts = (w / total) * 10000;
    const floored = Math.floor(exactBasisPts);
    return {
      idx,
      floored,
      remainder: exactBasisPts - floored,
    };
  });

  const remaining = 10000 - scaled.reduce((sum, s) => sum + s.floored, 0);
  const byRemainder = [...scaled].sort((a, b) => b.remainder - a.remainder);
  for (let i = 0; i < remaining; i += 1) {
    byRemainder[i].floored += 1;
  }

  const result = new Array(rawWeights.length);
  for (const entry of scaled) {
    result[entry.idx] = round2(entry.floored / 100);
  }
  return result;
}

/**
 * Largest-remainder (Hamilton) normalization over a keyed weight record so
 * rounded 2-decimal weights sum to exact 100.00 across `keys`.
 *
 * @template {string} K
 * @param {readonly K[]} keys
 * @param {Readonly<Record<K, number>>} rawByKey
 * @param {{ onNonPositive?: 'zero' | 'throw' }} [options]
 * @returns {Record<K, number>}
 */
export function normalizeHamiltonRecordTo100(keys, rawByKey, options = {}) {
  const rawList = keys.map((key) => rawByKey[key] ?? 0);
  const total = rawList.reduce((sum, val) => sum + val, 0);
  if (!Number.isFinite(total) || total <= 0) {
    if (options.onNonPositive === 'throw') {
      throw new Error('Cannot normalize non-positive group weights');
    }
    /** @type {Record<string, number>} */
    const zeros = {};
    for (const key of keys) {
      zeros[key] = 0;
    }
    return /** @type {Record<K, number>} */ (zeros);
  }

  const normalized = normalizeHamiltonTo100(rawList);
  /** @type {Record<string, number>} */
  const result = {};
  for (let i = 0; i < keys.length; i += 1) {
    result[keys[i]] = normalized[i];
  }
  return /** @type {Record<K, number>} */ (result);
}

/**
 * Normalizes non-negative group amounts into percentage shares rounded to
 * `decimals` decimal places (`1` for 0.1% privacy-minimized API storage, `2`
 * for 0.01% client preview) summing to exact 100, assigning any rounding
 * residual to the group with the largest amount.
 *
 * @template {string} K
 * @param {readonly K[]} keys
 * @param {Readonly<Record<K, number>>} amounts
 * @param {number} total
 * @param {1 | 2} [decimals=1]
 * @returns {Record<K, number>}
 */
export function normalizeSharesByLargest(keys, amounts, total, decimals = 1) {
  /** @type {Record<string, number>} */
  const shares = {};
  if (!Number.isFinite(total) || total <= 0 || keys.length === 0) {
    for (const key of keys) {
      shares[key] = 0;
    }
    return /** @type {Record<K, number>} */ (shares);
  }

  const scale = decimals === 2 ? 100 : 10;
  const targetUnits = 100 * scale;
  let sumUnits = 0;
  let largestKey = keys[0];
  let largestVal = -1;

  for (const key of keys) {
    const val = amounts[key] ?? 0;
    const units = Math.round(((val / total) * 100) * scale);
    shares[key] = units / scale;
    sumUnits += units;
    if (val > largestVal) {
      largestVal = val;
      largestKey = key;
    }
  }

  const residualUnits = targetUnits - sumUnits;
  if (residualUnits !== 0) {
    const adjustedUnits = Math.round(shares[largestKey] * scale) + residualUnits;
    shares[largestKey] = adjustedUnits / scale;
  }

  return /** @type {Record<K, number>} */ (shares);
}
