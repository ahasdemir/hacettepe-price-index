import type { WeightProfileId } from '../types';

/**
 * Builds the canonical path for the standalone editorial PDF bulletin route,
 * preserving the `?agirlik=tuik_2026` query parameter when the TÜİK 2026 profile is active.
 */
export function buildEditorialPdfPath(
  period?: string | null,
  weightProfile?: WeightProfileId
): string {
  const cleanPeriod = period?.trim() || null;
  const base = cleanPeriod ? `/rapor/${encodeURIComponent(cleanPeriod)}/pdf` : '/rapor/pdf';
  const query = weightProfile === 'tuik_2026' ? '?agirlik=tuik_2026' : '';
  return `${base}${query}`;
}

/**
 * Builds the canonical path for the monthly reports archive or a specific monthly report,
 * preserving `?agirlik=tuik_2026` when active.
 */
export function buildReportPath(
  period?: string | null,
  weightProfile?: WeightProfileId
): string {
  const cleanPeriod = period?.trim() || null;
  const base = cleanPeriod ? `/rapor/${encodeURIComponent(cleanPeriod)}` : '/rapor';
  const query = weightProfile === 'tuik_2026' ? '?agirlik=tuik_2026' : '';
  return `${base}${query}`;
}

/**
 * Builds the suggested filename stem (without .pdf) used for browser PDF export titles.
 */
export function buildEditorialPdfFilename(
  period: string,
  weightProfile: WeightProfileId
): string {
  const profileSlug = weightProfile === 'student_budget' ? 'ogrenci' : 'tuik2026';
  return `hutufe-bulten-${period}-${profileSlug}`;
}
