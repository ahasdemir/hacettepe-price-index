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
  window.localStorage.clear();
  window.history.replaceState({}, '', '/');
  document.title = '';
  delete document.documentElement.dataset.editorialPrint;
  delete document.documentElement.dataset.editorialView;
});

afterEach(() => {
  resetReportClientCache();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete document.documentElement.dataset.editorialPrint;
  delete document.documentElement.dataset.editorialView;
  window.history.replaceState({}, '', '/');
});

describe('EditorialPrintReport', () => {
  it('renders a complete independent editorial bulletin defaulting to student_budget with side-by-side Student and TÜİK 2026 profiles', () => {
    const { container } = render(
      <EditorialPrintReport
        primaryReport={STUDENT_REPORT}
        alternateReport={TUIK_REPORT}
      />
    );

    const article = screen.getByRole('article', { name: /Editoryal Enflasyon Bülteni/i });
    expect(article).toHaveAttribute('id', 'editorial-print-report');
    expect(within(article).getByText(/Aktif Profil: Öğrenci Sepeti/i)).toBeInTheDocument();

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

  it('renders a distinctive, clipping-safe masthead issue stamp for preliminary and finalized periods', () => {
    const longDateReport = {
      ...STUDENT_REPORT,
      lastDataUpdated: '2027-08-28',
    };

    const { container, rerender } = render(
      <EditorialPrintReport
        primaryReport={longDateReport}
        alternateReport={TUIK_REPORT}
        activeProfile="student_budget"
        asOfPeriod={STUDENT_REPORT.latestPeriod}
        standalone
      />
    );

    const article = screen.getByRole('article', { name: /Editoryal Enflasyon Bülteni/i });
    expect(article).toHaveClass('editorial-report-standalone');
    expect(article).toHaveAttribute('data-editorial-standalone', 'true');

    const identity = container.querySelector('.editorial-masthead-identity');
    const issueBox = container.querySelector('.editorial-issue-box');
    const issueKicker = container.querySelector('.editorial-issue-kicker');
    const issueMonth = container.querySelector('.editorial-issue-month');
    const issueMeta = container.querySelector('.editorial-issue-meta');
    const issueStatus = container.querySelector('.editorial-issue-status');

    expect(identity).not.toBeNull();
    expect(issueBox).not.toBeNull();
    expect(issueKicker).toHaveTextContent('BÜLTEN DÖNEMİ');
    expect(issueMonth).toHaveTextContent('ARALIK 2026');
    expect(issueMeta).toHaveTextContent('Güncelleme: 28 Ağu 2027');
    expect(issueStatus).toHaveTextContent('Öncü veri');

    // Finalized historical period shows Kesinleşmiş status badge inside the stamp
    rerender(
      <EditorialPrintReport
        primaryReport={TUIK_REPORT}
        alternateReport={longDateReport}
        activeProfile="tuik_2026"
        asOfPeriod="2026-11"
        standalone
      />
    );
    expect(container.querySelector('.editorial-issue-month')).toHaveTextContent('KASIM 2026');
    expect(container.querySelector('.editorial-issue-status')).toHaveTextContent('Kesinleşmiş');
    expect(within(article).getByText(/Aktif Profil: TÜİK 2026 Normalize/i)).toBeInTheDocument();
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

describe('App dedicated PDF route & print lifecycle', () => {
  it('navigates to dedicated /rapor/:period/pdf page on Header PDF click without forcing window.print()', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', stubReportFetch());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});

    render(<App />);

    // Wait for home page to finish loading precomputed report
    await screen.findByRole('heading', { level: 1, name: /Hacettepe’de öğrenci enflasyonu/i });

    // Editorial report is not mounted on initial home load
    expect(document.getElementById('editorial-print-report')).toBeNull();
    expect(document.documentElement.dataset.editorialView).toBeUndefined();

    // Clicking Header "PDF Rapor" opens dedicated standalone PDF route instead of print dialog
    const pdfLink = screen.getByRole('link', { name: /Editoryal PDF Bültenini Aç/i });
    await user.click(pdfLink);

    expect(printSpy).not.toHaveBeenCalled();
    expect(window.location.pathname).toMatch(/^\/rapor\/\d{4}-\d{2}\/pdf$/);

    const article = await screen.findByRole('article', { name: /Editoryal Enflasyon Bülteni/i });
    expect(article).toHaveAttribute('data-editorial-standalone', 'true');
    expect(document.documentElement.dataset.editorialView).toBe('true');
    expect(document.title).toContain('PDF Bülteni');

    // Main dark site nav is hidden on standalone PDF page
    expect(screen.queryByRole('navigation', { name: 'Sayfa gezintisi' })).not.toBeInTheDocument();

    // Explicit opt-in "PDF Kaydet / Yazdır" triggers window.print() with clean filename title
    const savePdfBtn = screen.getByRole('button', { name: /PDF Kaydet \/ Yazdır/i });
    await user.click(savePdfBtn);
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(document.title).toMatch(/^hutufe-bulten-\d{4}-\d{2}-ogrenci$/);

    fireEvent(window, new Event('afterprint'));
    expect(document.title).toContain('PDF Bülteni');
  });

  it('loads historical /rapor/2026-11/pdf?agirlik=tuik_2026 with student_budget primary, strips ?agirlik=, hides weight switcher, and preserves localStorage', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('hutufe_weight_profile', 'tuik_2026');
    window.history.replaceState({}, '', '/rapor/2026-11/pdf?agirlik=tuik_2026');
    vi.stubGlobal('fetch', stubReportFetch());

    render(<App />);

    const article = await screen.findByRole('article', {
      name: 'hütüfe Editoryal Enflasyon Bülteni — Kasım 2026',
    });
    expect(within(article).getByText(/Aktif Profil: Öğrenci Sepeti/i)).toBeInTheDocument();
    expect(within(article).getByText('hütüfe · Öğrenci Sepeti')).toBeInTheDocument();
    expect(within(article).getByText('hütüfe · TÜİK 2026 Normalize')).toBeInTheDocument();
    expect(document.documentElement.dataset.editorialView).toBe('true');

    // No weight profile switcher in standalone PDF viewer toolbar
    expect(screen.queryByRole('group', { name: 'Ağırlık profili seçimi' })).not.toBeInTheDocument();

    // Query param is stripped cleanly, while homepage localStorage preference stays intact
    await waitFor(() => {
      expect(window.location.pathname).toBe('/rapor/2026-11/pdf');
      expect(window.location.search).toBe('');
    });
    expect(window.localStorage.getItem('hutufe_weight_profile')).toBe('tuik_2026');

    // Period navigation links are clean without ?agirlik=
    const prevLink = screen.getByRole('link', { name: /Önceki bülten: Ekim 2026/i });
    expect(prevLink).toHaveAttribute('href', '/rapor/2026-10/pdf');

    // Navigating back to Bülten Özeti returns cleanly to /rapor/2026-11 without ?agirlik=
    const backLink = screen.getByRole('link', { name: /Bülten Özeti/i });
    expect(backLink).toHaveAttribute('href', '/rapor/2026-11');
    await user.click(backLink);
    expect(window.location.pathname).toBe('/rapor/2026-11');
    expect(window.location.search).toBe('');
    expect(document.documentElement.dataset.editorialView).toBeUndefined();
    expect(
      await screen.findByRole('heading', { name: 'Kasım 2026 Öğrenci Enflasyonu Raporu' })
    ).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Ağırlık profili seçimi' })).not.toBeInTheDocument();
  });

  it('renders graceful recovery card for unknown /rapor/:period/pdf slugs', async () => {
    window.history.replaceState({}, '', '/rapor/2099-05/pdf');
    vi.stubGlobal('fetch', stubReportFetch());

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        name: /“2099-05” dönemi için editoryal PDF bülteni yok/i,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Güncel Bülteni Aç/i })).toBeInTheDocument();
  });

  it('activates EditorialPrintReport with student_budget primary and ogrenci filename on native beforeprint even when home is viewing tuik_2026', async () => {
    window.history.replaceState({}, '', '/?agirlik=tuik_2026');
    const fetchMock = stubReportFetch();
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await screen.findByRole('heading', { level: 1, name: /Hacettepe’de öğrenci enflasyonu/i });
    // Home loads tuik_2026 as primary and warms up student_budget for instant beforeprint
    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/report-tuik_2026.json',
        expect.objectContaining({ method: 'GET' })
      );
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/report-student_budget.json',
        expect.objectContaining({ method: 'GET' })
      );
    });

    const profileGroup = screen.getByRole('group', { name: 'Ağırlık profili seçimi' });
    expect(within(profileGroup).getByRole('button', { name: 'TÜİK 2026' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );

    expect(document.getElementById('editorial-print-report')).toBeNull();
    // Wait for idle preload of EditorialPrintReport chunk on home page
    await waitFor(
      () => {
        fireEvent(window, new Event('beforeprint'));
        expect(document.documentElement.dataset.editorialPrint).toBe('true');
      },
      { timeout: 2000 }
    );

    const printedArticle = document.getElementById('editorial-print-report');
    expect(printedArticle).not.toBeNull();
    expect(document.title).toMatch(/^hutufe-bulten-\d{4}-\d{2}-ogrenci$/);
    expect(within(printedArticle as HTMLElement).getByText(/Aktif Profil: Öğrenci Sepeti/i)).toBeInTheDocument();
    expect(within(printedArticle as HTMLElement).getByText('hütüfe · Öğrenci Sepeti')).toBeInTheDocument();
    expect(within(printedArticle as HTMLElement).getByText('hütüfe · TÜİK 2026 Normalize')).toBeInTheDocument();

    fireEvent(window, new Event('afterprint'));
    expect(document.documentElement.dataset.editorialPrint).toBeUndefined();
    expect(document.getElementById('editorial-print-report')).toBeNull();
    expect(window.location.search).toBe('?agirlik=tuik_2026');
  });
});
