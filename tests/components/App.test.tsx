// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import { computeIndexReport } from '../../src/data/indexEngine';
import { resetReportClientCache } from '../../src/data/reportClient';
import {
  buildReportMeta,
  serializePublicIndexReport,
} from '../../src/data/reportPayload';

const STUDENT_REPORT_JSON = serializePublicIndexReport(computeIndexReport('student_budget'));
const TUIK_REPORT_JSON = serializePublicIndexReport(computeIndexReport('tuik_2026'));
const REPORT_META_JSON = buildReportMeta(computeIndexReport('student_budget'));

function createAppFetchMock(eligible: boolean | Array<boolean>) {
  const eligibilityQueue = Array.isArray(eligible) ? [...eligible] : [eligible];
  let surveyCallIndex = 0;

  return vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string' ? input : input.toString();
    if (url.endsWith('/api/survey')) {
      const idx = Math.min(surveyCallIndex, eligibilityQueue.length - 1);
      surveyCallIndex += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({ ok: true, eligible: eligibilityQueue[idx] }),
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
});

afterEach(() => {
  resetReportClientCache();
  window.localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('App routing, access control & shell', () => {
  it('renders skip link, home report sections, and hides survey nav when off-campus', async () => {
    const fetchMock = createAppFetchMock(false);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const skipLink = screen.getByRole('link', { name: 'Ana içeriğe atla' });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');

    // Home sections render (lazy-loaded) after precomputed report loads
    expect(
      await screen.findByRole('heading', { level: 2, name: /Sepet Gezgini/i }, { timeout: 5000 })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/survey',
        expect.objectContaining({ method: 'GET' })
      );
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/report-student_budget.json',
        expect.objectContaining({ method: 'GET' })
      );
    });

    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    expect(within(desktopNav).queryByRole('link', { name: 'Harcama Anketi' })).not.toBeInTheDocument();

    // Switching weight profile in Header updates pressed state and loads TÜİK 2026 profile
    const user = userEvent.setup();
    const profileGroup = screen.getByRole('group', { name: 'Ağırlık profili seçimi' });
    const tuikBtn = within(profileGroup).getByRole('button', { name: 'TÜİK 2026' });
    await user.click(tuikBtn);
    expect(tuikBtn).toHaveAttribute('aria-pressed', 'true');

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/data/report-tuik_2026.json',
        expect.objectContaining({ method: 'GET' })
      );
    });
    expect(window.location.search).toBe('?agirlik=tuik_2026');
    expect(window.localStorage.getItem('hutufe_weight_profile')).toBe('tuik_2026');
  });

  it('defaults /rapor and /rapor/:period to student_budget without weight switcher, strips ?agirlik=, and preserves homepage preference', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem('hutufe_weight_profile', 'tuik_2026');
    window.history.replaceState({}, '', '/rapor/2026-11?agirlik=tuik_2026');

    const fetchMock = createAppFetchMock(false);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Kasım 2026 Öğrenci Enflasyonu Raporu' })
    ).toBeInTheDocument();

    // No weight profile switcher on /rapor/:period
    expect(screen.queryByRole('group', { name: 'Ağırlık profili seçimi' })).not.toBeInTheDocument();

    // Clean URL without ?agirlik=, student basket loaded, and localStorage preserved for home
    await waitFor(() => {
      expect(window.location.pathname).toBe('/rapor/2026-11');
      expect(window.location.search).toBe('');
    });
    expect(window.localStorage.getItem('hutufe_weight_profile')).toBe('tuik_2026');
    const pdfLinks = screen.getAllByRole('link', { name: /PDF Bültenini Aç/i });
    expect(pdfLinks.length).toBeGreaterThanOrEqual(2);
    for (const link of pdfLinks) {
      expect(link).toHaveAttribute('href', '/rapor/2026-11/pdf');
    }
    expect(screen.getByText(/Sepet:/i)).not.toHaveTextContent('TÜİK 2026 Normalize');

    // Navigating back to homepage restores user's TÜİK 2026 preference cleanly
    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    await user.click(within(desktopNav).getByRole('link', { name: 'Genel Rapor' }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/');
      expect(window.location.search).toBe('?agirlik=tuik_2026');
    });
    const profileGroup = screen.getByRole('group', { name: 'Ağırlık profili seçimi' });
    expect(within(profileGroup).getByRole('button', { name: 'TÜİK 2026' })).toHaveAttribute(
      'aria-pressed',
      'true'
    );
  });

  it('shows off-campus campus-only card on /anket without fetching report payloads and transitions to SurveyPage after recheck succeeds', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/anket');

    const fetchMock = createAppFetchMock([false, false, true]);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Bu anket yalnızca Hacettepe kampüs ağından doldurulabilir/i,
      })
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'eduroam' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Hacettepe VPN' })).toBeInTheDocument();
    expect(document.title).toContain('Kampüs Erişimi Gerekli');

    // First recheck stays denied and displays status feedback
    await user.click(screen.getByRole('button', { name: 'Tekrar Kontrol Et' }));
    expect(
      await screen.findByText(/Bağlantınız hâlâ Hacettepe kampüs ağı dışında görünmektedir/i)
    ).toBeInTheDocument();

    // Second recheck succeeds -> lazy loads SurveyPage
    await user.click(screen.getByRole('button', { name: 'Tekrar Kontrol Et' }));
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Hacettepe öğrenci sepetini birlikte ölçelim/i,
      })
    ).toBeInTheDocument();
    expect(document.title).toContain('Harcama Anketi');

    // /anket must NEVER fetch full report or report-meta payloads
    const fetchedUrls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(fetchedUrls.some((url) => url.includes('/data/report-'))).toBe(false);
  });

  it('renders ReferencesPage on /referanslar using only lightweight report-meta.json and allows returning home', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/referanslar');
    const fetchMock = createAppFetchMock(true);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    await waitFor(() => {
      expect(document.title).toContain('Referanslar');
    });
    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Öğrenci sepetinin ampirik temeli ve kaynakçası/i,
      })
    ).toBeInTheDocument();

    // /referanslar fetches ONLY report-meta.json, NOT the full report time series
    const initialUrls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(initialUrls).toContain('/data/report-meta.json');
    expect(initialUrls.some((url) => url.includes('report-student_budget.json'))).toBe(false);
    expect(initialUrls.some((url) => url.includes('report-tuik_2026.json'))).toBe(false);

    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    expect(await within(desktopNav).findByRole('link', { name: 'Harcama Anketi' })).toBeInTheDocument();

    await user.click(within(desktopNav).getByRole('link', { name: 'Genel Rapor' }));
    expect(window.location.pathname).toBe('/');
    expect(
      await screen.findByRole('heading', { level: 2, name: /Sepet Gezgini/i }, { timeout: 5000 })
    ).toBeInTheDocument();
  });

  it('renders NotFoundCard for unknown routes without fetching report payloads and navigates back to home', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/bilinmeyen-rota');
    const fetchMock = createAppFetchMock(false);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Aradığınız sayfa bulunamadı/i })
    ).toBeInTheDocument();

    const beforeNavUrls = fetchMock.mock.calls.map(([url]) => String(url));
    expect(beforeNavUrls.some((url) => url.includes('/data/report-'))).toBe(false);

    await user.click(screen.getByRole('link', { name: 'Ana Rapora Dön' }));
    expect(window.location.pathname).toBe('/');
    expect(
      await screen.findByRole('heading', { level: 2, name: /Sepet Gezgini/i }, { timeout: 5000 })
    ).toBeInTheDocument();
  });
});
