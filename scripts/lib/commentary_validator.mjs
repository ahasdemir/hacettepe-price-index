/**
 * Pure validation & hallucination-guard utilities for AI-generated editorial commentary.
 * Ensures every generated headline & monthly summary:
 *  - references real COICOP group & subgroup IDs,
 *  - contains zero raw TRY (₺) currency prices and zero markdown syntax,
 *  - only cites percentage numbers that actually exist in the verified dataset (within ±0.15 rounding).
 */

export const VALID_GROUP_IDS = new Set([
  'gida',
  'ulastirma',
  'barinma',
  'yemekhane_kafe',
  'giyim',
  'spor_kultur',
  'bilgi_iletisim',
  'alkol_tutun',
  'egitim_kampus',
]);

export const VALID_METRIC_KINDS = new Set([
  'subgroup_mom',
  'subgroup_yoy',
  'group_mom',
  'group_yoy',
  'group_cumulative',
]);

const MARKDOWN_RE = /(\*\*|__|##|`|\[[^\]]+\]\([^)]+\))/;
const TRY_RE = /(₺|\bTL\b)/i;

/**
 * Extracts all percentage / puan numeric magnitudes cited in Turkish prose
 * (e.g. `%25,5`, `+%33,66`, `-%2,9`, `1,4 puan`, `25.5%`).
 */
export function extractCitedNumbers(text) {
  if (typeof text !== 'string' || !text) return [];
  const found = [];
  const patterns = [
    /[+-]?\s*%\s*(\d{1,3}(?:[.,]\d{1,2})?)/g,
    /([+-]?\d{1,3}(?:[.,]\d{1,2})?)\s*%/g,
    /([+-]?\d{1,3}(?:[.,]\d{1,2})?)\s*puan\b/gi,
  ];
  for (const re of patterns) {
    for (const match of text.matchAll(re)) {
      const raw = String(match[1]).replace(',', '.');
      const num = Math.abs(Number.parseFloat(raw));
      if (Number.isFinite(num)) {
        found.push(num);
      }
    }
  }
  return found;
}

/**
 * Collects all legitimate numeric magnitudes present in a facts payload so any cited
 * percentage or puan figure in LLM output can be cross-checked against real data.
 */
export function collectAllowedNumbers(factsObj) {
  const allowed = new Set([0, 100]);
  const visit = (node) => {
    if (typeof node === 'number' && Number.isFinite(node)) {
      const abs = Math.abs(node);
      allowed.add(Number(abs.toFixed(2)));
      allowed.add(Number(abs.toFixed(1)));
      allowed.add(Math.round(abs));
      return;
    }
    if (Array.isArray(node)) {
      for (const item of node) visit(item);
      return;
    }
    if (node && typeof node === 'object') {
      for (const val of Object.values(node)) visit(val);
    }
  };
  visit(factsObj);
  return [...allowed];
}

export function findUnverifiedNumbers(text, allowedNumbers, tolerance = 0.16) {
  const cited = extractCitedNumbers(text);
  const unverified = [];
  for (const val of cited) {
    const matched = allowedNumbers.some((a) => Math.abs(a - val) <= tolerance);
    if (!matched) {
      unverified.push(val);
    }
  }
  return unverified;
}

/**
 * Validates the 4 daily agenda highlights produced by the LLM.
 * @param {unknown} rawHighlights
 * @param {{ subgroupToGroup: Map<string, string>, subgroupMetrics: Map<string, { mom: number | null, yoy: number | null }>, allowedNumbers: number[] }} ctx
 * @returns {{ ok: true, highlights: Array<{ id: string, groupId: string, subgroupId?: string, metricKind: string, kicker: string, title: string }> } | { ok: false, errors: string[] }}
 */
export function validateDailyHighlights(rawHighlights, ctx) {
  const errors = [];
  if (!Array.isArray(rawHighlights) || rawHighlights.length !== 4) {
    return {
      ok: false,
      errors: [`Expected exactly 4 highlights, got ${Array.isArray(rawHighlights) ? rawHighlights.length : typeof rawHighlights}`],
    };
  }

  const cleaned = [];
  const seenIds = new Set();
  const seenGroups = new Set();
  const seenSubgroups = new Set();

  for (let i = 0; i < rawHighlights.length; i++) {
    const item = rawHighlights[i];
    const prefix = `highlights[${i}]`;
    if (!item || typeof item !== 'object') {
      errors.push(`${prefix}: must be an object`);
      continue;
    }

    const id = typeof item.id === 'string' ? item.id.trim().toLowerCase().replace(/[^a-z0-9_-]/g, '') : '';
    const groupId = typeof item.groupId === 'string' ? item.groupId.trim() : '';
    const subgroupId =
      typeof item.subgroupId === 'string' && item.subgroupId.trim().length > 0
        ? item.subgroupId.trim()
        : undefined;
    const metricKind = typeof item.metricKind === 'string' ? item.metricKind.trim() : '';
    const kicker = typeof item.kicker === 'string' ? item.kicker.replace(/\s+/g, ' ').trim() : '';
    const title = typeof item.title === 'string' ? item.title.replace(/\s+/g, ' ').trim() : '';

    if (!id || id.length > 40) {
      errors.push(`${prefix}.id: invalid slug "${item.id}"`);
    } else if (seenIds.has(id)) {
      errors.push(`${prefix}.id: duplicate id "${id}"`);
    } else {
      seenIds.add(id);
    }

    if (!VALID_GROUP_IDS.has(groupId)) {
      errors.push(`${prefix}.groupId: unknown group "${groupId}"`);
    } else {
      seenGroups.add(groupId);
    }

    if (subgroupId !== undefined) {
      const parentGroup = ctx.subgroupToGroup.get(subgroupId);
      if (!parentGroup) {
        errors.push(`${prefix}.subgroupId: unknown subgroup "${subgroupId}"`);
      } else if (parentGroup !== groupId) {
        errors.push(`${prefix}.subgroupId: "${subgroupId}" belongs to "${parentGroup}", not "${groupId}"`);
      } else if (seenSubgroups.has(subgroupId)) {
        errors.push(`${prefix}.subgroupId: duplicate subgroup "${subgroupId}"`);
      } else {
        seenSubgroups.add(subgroupId);
      }
    }

    if (!VALID_METRIC_KINDS.has(metricKind)) {
      errors.push(`${prefix}.metricKind: invalid metricKind "${metricKind}"`);
    } else if (metricKind.startsWith('subgroup_')) {
      if (!subgroupId) {
        errors.push(`${prefix}.metricKind: "${metricKind}" requires a valid subgroupId`);
      } else {
        const metrics = ctx.subgroupMetrics.get(subgroupId);
        const field = metricKind === 'subgroup_mom' ? 'mom' : 'yoy';
        if (!metrics || metrics[field] === null || metrics[field] === undefined) {
          errors.push(`${prefix}.metricKind: subgroup "${subgroupId}" has null ${field}`);
        }
      }
    }

    if (kicker.length < 3 || kicker.length > 38) {
      errors.push(`${prefix}.kicker: length ${kicker.length} out of bounds [3..38]`);
    }
    if (TRY_RE.test(kicker) || MARKDOWN_RE.test(kicker)) {
      errors.push(`${prefix}.kicker: contains forbidden currency symbol or markdown`);
    }

    if (title.length < 24 || title.length > 155) {
      errors.push(`${prefix}.title: length ${title.length} out of bounds [24..155]`);
    }
    if (TRY_RE.test(title) || MARKDOWN_RE.test(title)) {
      errors.push(`${prefix}.title: contains forbidden currency symbol or markdown`);
    }

    const badNums = findUnverifiedNumbers(title, ctx.allowedNumbers);
    if (badNums.length > 0) {
      errors.push(`${prefix}.title: unverified number(s) [${badNums.join(', ')}] in "${title}"`);
    }

    cleaned.push({
      id,
      groupId,
      ...(subgroupId ? { subgroupId } : {}),
      metricKind,
      kicker,
      title,
    });
  }

  if (seenGroups.size < 3) {
    errors.push(`highlights must span at least 3 distinct expenditure groups (got ${seenGroups.size})`);
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, highlights: cleaned };
}

/**
 * Validates a pair of monthly executive summary texts (`student_budget` and `tuik_2026`).
 */
export function validateMonthlySummaryPair(rawPair, allowedNumbers) {
  const errors = [];
  if (!rawPair || typeof rawPair !== 'object') {
    return { ok: false, errors: ['monthly summary payload must be an object'] };
  }

  const out = {};
  for (const key of ['student_budget', 'tuik_2026']) {
    const raw = rawPair[key];
    const text = typeof raw === 'string' ? raw.replace(/\s+/g, ' ').trim() : '';
    if (text.length < 80 || text.length > 520) {
      errors.push(`${key}: length ${text.length} out of bounds [80..520]`);
      continue;
    }
    if (TRY_RE.test(text) || MARKDOWN_RE.test(text)) {
      errors.push(`${key}: contains forbidden currency symbol or markdown`);
      continue;
    }
    const badNums = findUnverifiedNumbers(text, allowedNumbers);
    if (badNums.length > 0) {
      errors.push(`${key}: unverified number(s) [${badNums.join(', ')}]`);
      continue;
    }
    out[key] = text;
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, summaries: out };
}
