import type { WeightProfileId } from '../types';

/**
 * Builds the canonical path for the standalone editorial PDF bulletin route.
 */
export function buildEditorialPdfPath(period?: string | null): string {
  const cleanPeriod = period?.trim() || null;
  return cleanPeriod ? `/rapor/${encodeURIComponent(cleanPeriod)}/pdf` : '/rapor/pdf';
}

/**
 * Builds the canonical path for the monthly reports archive or a specific monthly report.
 */
export function buildReportPath(period?: string | null): string {
  const cleanPeriod = period?.trim() || null;
  return cleanPeriod ? `/rapor/${encodeURIComponent(cleanPeriod)}` : '/rapor';
}

/**
 * Builds the suggested filename stem (without .pdf) used for browser PDF export titles.
 */
export function buildEditorialPdfFilename(
  period: string,
  weightProfile: WeightProfileId = 'student_budget'
): string {
  const profileSlug = weightProfile === 'student_budget' ? 'ogrenci' : 'tuik2026';
  return `hutufe-bulten-${period}-${profileSlug}`;
}
