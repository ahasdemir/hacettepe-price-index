/**
 * Single-source-of-truth Turkish text & identifier helpers shared across
 * frontend data builders and Node.js pipeline scripts.
 *
 * Pure zero-dependency ESM (browser, Node 20+, Vite, Vitest, Vercel).
 */

/**
 * Converts a Turkish display string into a lowercase ASCII underscore slug
 * (e.g. `"Kadın ve kız çocuk giysileri"` -> `"kadin_ve_kiz_cocuk_giysileri"`).
 *
 * @param {string} value
 * @returns {string}
 */
export function slugifyTr(value) {
  return value
    .toLocaleLowerCase('tr-TR')
    .replace(/ı/g, 'i')
    .replace(/ğ/g, 'g')
    .replace(/ü/g, 'u')
    .replace(/ş/g, 's')
    .replace(/ö/g, 'o')
    .replace(/ç/g, 'c')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '');
}
