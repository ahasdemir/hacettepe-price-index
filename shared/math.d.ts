export function round2(value: number): number;
export function round4(value: number): number;
export function normalizeHamiltonTo100(rawWeights: readonly number[]): number[];
export function normalizeHamiltonRecordTo100<K extends string>(
  keys: readonly K[],
  rawByKey: Readonly<Record<K, number>>,
  options?: { onNonPositive?: 'zero' | 'throw' }
): Record<K, number>;
export function normalizeSharesByLargest<K extends string>(
  keys: readonly K[],
  amounts: Readonly<Record<K, number>>,
  total: number,
  decimals?: 1 | 2
): Record<K, number>;
