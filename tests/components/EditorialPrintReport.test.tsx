// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import {
  PrintHorizontalBarChart,
  PrintMonthlyBarChart,
  PrintMultiLineChart,
} from '../../src/components/EditorialPrintCharts';
import { EditorialPrintReport } from '../../src/components/EditorialPrintReport';
import { computeIndexReport } from '../../src/data/indexEngine';
import { resetReportClientCache } from '../../src/data/reportClient';
import {
  buildReportMeta,
  serializePublicIndexReport,
} from '../../src/data/reportPayload';

const STUDENT_REPORT = computeIndexReport('student_budget');
const TUIK_REPORT = computeIndexReport('tuik_2026');
const STUDENT_REPORT_JSON = serializePublicIndexReport(STUDENT_REPORT);
const TUIK_REPORT_JSON = serializePublicIndexReport(TUIK_REPORT);
const REPORT_META_JSON = buildReportMeta(STUDENT_REPORT);

function stubReportFetch() {
  return vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.endsWith('/api/survey')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, eligible: false }),
      };
    }
    if (url.endsWith('/data/report-student_budget.json')) {
      return { ok: true, status: 200, json: async () => STUDENT_REPORT_JSON };
    }
    if (url.endsWith('/data/report-tuik_2026.json')) {
      return { ok: true, status: 200, json: async () => TUIK_REPORT_JSON };
    }
    if (url.endsWith('/data/report-meta.json')) {
      return { ok: true, status: 200, json: async () => REPORT_META_JSON };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  });
}

beforeEach(() => {
  resetReportClientCache();
  window.history.replaceState({}, '', '/');
  document.title = '';
  delete document.documentElement.dataset.editorialPrint;
});

afterEach(() => {
  resetReportClientCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.editorialPrint;
  window.history.replaceState({}, '', '/');
});

describe('EditorialPrintReport', () => {
  it('renders a complete independent editorial bulletin with side-by-side Student and TÜİK 2026 profiles', () => {
    const { container } = render(
      <EditorialPrintReport
        primaryReport={STUDENT_REPORT}
        alternateReport={TUIK_REPORT}
        activeProfile="student_budget"
      />
    );

    const article = screen.getByRole('article', { name: /Editoryal Enflasyon Bülteni/i });
    expect(article).toHaveAttribute('id', 'editorial-print-report');

    // Side-by-side profile rows in Executive Summary
    expect(within(article).getByText('hütüfe · Öğrenci Sepeti')).toBeInTheDocument();
    expect(within(article).getByText('hütüfe · TÜİK 2026 Normalize')).toBeInTheDocument();
    expect(within(article).getByText('Web TÜFE (Türkiye Geneli)')).toBeInTheDocument();
    expect(within(article).getByText('Resmi TÜİK TÜFE (13 Bölüm)')).toBeInTheDocument();

    // All 5 editorial sections present
    expect(within(article).getByText(/02 · HARCAMA GRUPLARI VE MANŞET KATKISI/i)).toBeInTheDocument();
    expect(within(article).getByText(/03 · BESLENME VE GIDA ENTEGRASYONU/i)).toBeInTheDocument();
    expect(within(article).getByText(/04 · TAM SEPET VE ALT GRUP DÖKÜMÜ/i)).toBeInTheDocument();
    expect(
      within(article).getByText(/05 · AYLIK ZAMAN SERİSİ, VERİ KALİTESİ VE METODOLOJİ/i)
    ).toBeInTheDocument();

    // Every single COICOP group and every subgroup is rendered expanded (no hidden/collapsed groups)
    const fullText = article.textContent ?? '';
    for (const group of STUDENT_REPORT.groups) {
      expect(fullText).toContain(group.shortName);
    }
    for (const sg of STUDENT_REPORT.allSubgroups) {
      expect(fullText).toContain(sg.code);
      expect(fullText).toContain(sg.name);
    }

    // All pure-SVG vector charts rendered without NaN coordinates
    const svgs = container.querySelectorAll('svg.editorial-svg');
    expect(svgs.length).toBeGreaterThanOrEqual(6);
    for (const svg of svgs) {
      expect(svg.innerHTML).not.toContain('NaN');
    }

    // APA 7 colophon present
    expect(within(article).getByText(/Kaynak Gösterimi \(APA 7\)/i)).toBeInTheDocument();
    expect(within(article).getByText(/Hasdemir, A\./i)).toBeInTheDocument();
  });

  it('supports TÜİK 2026 as the active primary profile while still displaying Öğrenci Sepeti alongside it', () => {
    render(
      <EditorialPrintReport
        primaryReport={TUIK_REPORT}
        alternateReport={STUDENT_REPORT}
        activeProfile="tuik_2026"
      />
    );

    const article = screen.getByRole('article', { name: /Editoryal Enflasyon Bülteni/i });
    expect(within(article).getByText(/Aktif Profil: TÜİK 2026 Normalize/i)).toBeInTheDocument();
    expect(within(article).getByText('hütüfe · Öğrenci Sepeti')).toBeInTheDocument();
    expect(within(article).getByText('hütüfe · TÜİK 2026 Normalize')).toBeInTheDocument();
  });
});

describe('EditorialPrintCharts edge cases', () => {
  it('handles empty data and null gaps gracefully without producing NaN coordinates', () => {
    const { container: emptyLine } = render(
      <PrintMultiLineChart series={[]} labels={[]} ariaLabel="Boş çizgi" />
    );
    expect(emptyLine.querySelector('svg')).toBeNull();

    const { container: emptyBar } = render(
      <PrintMonthlyBarChart data={[]} barColor="#5B21B6" ariaLabel="Boş çubuk" />
    );
    expect(emptyBar.querySelector('svg')).toBeNull();

    const { container: emptyHBar } = render(
      <PrintHorizontalBarChart rows={[]} valueFormatter={(v) => String(v)} ariaLabel="Boş yatay" />
    );
    expect(emptyHBar.querySelector('svg')).toBeNull();

    const { container: mixedLine } = render(
      <PrintMultiLineChart
        labels={['Oca 25', 'Şub 25', 'Mar 25']}
        baseline={100}
        series={[
          { id: 'a', label: 'A', color: '#5B21B6', values: [100, null, 100] },
          { id: 'b', label: 'B', color: '#B91C1C', values: [100, 100.5, 100.2] },
        ]}
        ariaLabel="Karışık çizgi"
      />
    );
    expect(mixedLine.querySelector('svg')).not.toBeNull();
    expect(mixedLine.innerHTML).not.toContain('NaN');

    const { container: negBar } = render(
      <PrintMonthlyBarChart
        data={[
          { label: 'Oca 25', value: -1.2, overlay: 0.5 },
          { label: 'Şub 25', value: 2.4, overlay: null },
          { label: 'Mar 25', value: 1.8, overlay: 1.5 },
        ]}
        barColor="#5B21B6"
        ariaLabel="Negatif ve pozitif çubuk"
      />
    );
    expect(negBar.querySelector('svg')).not.toBeNull();
    expect(negBar.innerHTML).not.toContain('NaN');
  });
});

describe('App editorial print lifecycle', () => {
  it('mounts independent EditorialPrintReport on PDF click, triggers window.print(), and cleans up on afterprint', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', stubReportFetch());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    render(<App />);

    // Wait for home page to finish loading precomputed report
    await screen.findByRole('heading', { level: 1, name: /Hacettepe’de öğrenci enflasyonu/i });

    // Not mounted on initial screen load
    expect(document.getElementById('editorial-print-report')).toBeNull();
    expect(document.documentElement.dataset.editorialPrint).toBeUndefined();

    const pdfButton = screen.getByRole('button', { name: /Editoryal PDF Raporu Yazdır/i });
    await user.click(pdfButton);

    await waitFor(() => {
      expect(printSpy).toHaveBeenCalledTimes(1);
    });
    expect(document.documentElement.dataset.editorialPrint).toBe('true');
    expect(document.getElementById('editorial-print-report')).not.toBeNull();
    expect(document.title).toMatch(/^hutufe-bulten-\d{4}-\d{2}-ogrenci$/);

    // afterprint unmounts the editorial DOM and restores document.title
    fireEvent(window, new Event('afterprint'));
    expect(document.documentElement.dataset.editorialPrint).toBeUndefined();
    expect(document.getElementById('editorial-print-report')).toBeNull();
    expect(document.title).toBe('hütüfe · Hacettepe Öğrenci Fiyat Endeksi');
  });

  it('activates EditorialPrintReport automatically on native beforeprint (Ctrl+P) on home page', async () => {
    const fetchMock = stubReportFetch();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await screen.findByRole('heading', { level: 1, name: /Hacettepe’de öğrenci enflasyonu/i });
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/report-tuik_2026.json',
        expect.objectContaining({ method: 'GET' })
      );
    });

    expect(document.getElementById('editorial-print-report')).toBeNull();
    fireEvent(window, new Event('beforeprint'));
    expect(document.documentElement.dataset.editorialPrint).toBe('true');
    expect(document.getElementById('editorial-print-report')).not.toBeNull();

    fireEvent(window, new Event('afterprint'));
    expect(document.documentElement.dataset.editorialPrint).toBeUndefined();
    expect(document.getElementById('editorial-print-report')).toBeNull();
  });
});
