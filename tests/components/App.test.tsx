// @vitest-environment jsdom
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';

function mockSurveyEligibility(eligible: boolean) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: async () => ({ ok: true, eligible }),
  });
}

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  document.title = '';
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('App routing, access control & shell', () => {
  it('renders skip link, home report sections, and hides survey nav when off-campus', async () => {
    const fetchMock = mockSurveyEligibility(false);
    vi.stubGlobal('fetch', fetchMock);

    render(<App />);

    const skipLink = screen.getByRole('link', { name: 'Ana içeriğe atla' });
    expect(skipLink).toHaveAttribute('href', '#main-content');
    expect(screen.getByRole('main')).toHaveAttribute('id', 'main-content');

    // Home sections render (lazy-loaded)
    expect(
      await screen.findByRole('heading', { level: 2, name: /Sepet Gezgini/i }, { timeout: 5000 })
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/survey',
        expect.objectContaining({ method: 'GET' })
      );
    });

    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    expect(within(desktopNav).queryByRole('link', { name: 'Harcama Anketi' })).not.toBeInTheDocument();

    // Switching weight profile in Header updates pressed state
    const user = userEvent.setup();
    const profileGroup = screen.getByRole('group', { name: 'Ağırlık profili seçimi' });
    const tuikBtn = within(profileGroup).getByRole('button', { name: 'TÜİK 2026' });
    await user.click(tuikBtn);
    expect(tuikBtn).toHaveAttribute('aria-pressed', 'true');
  });

  it('shows off-campus campus-only card on /anket and transitions to SurveyPage after recheck succeeds', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/anket');

    const fetchMock = vi
      .fn()
      // Initial mount check: denied
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, eligible: false }),
      })
      // First recheck: still denied
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, eligible: false }),
      })
      // Second recheck: allowed (on campus / VPN)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: async () => ({ ok: true, eligible: true }),
      });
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
  });

  it('renders ReferencesPage on /referanslar and allows returning home', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/referanslar');
    vi.stubGlobal('fetch', mockSurveyEligibility(true));

    render(<App />);

    await waitFor(() => {
      expect(document.title).toContain('Referanslar');
    });
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();

    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    expect(await within(desktopNav).findByRole('link', { name: 'Harcama Anketi' })).toBeInTheDocument();

    await user.click(within(desktopNav).getByRole('link', { name: 'Genel Rapor' }));
    expect(window.location.pathname).toBe('/');
    expect(
      await screen.findByRole('heading', { level: 2, name: /Sepet Gezgini/i }, { timeout: 5000 })
    ).toBeInTheDocument();
  });

  it('renders NotFoundCard for unknown routes and navigates back to home', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/bilinmeyen-rota');
    vi.stubGlobal('fetch', mockSurveyEligibility(false));

    render(<App />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Aradığınız sayfa bulunamadı/i })
    ).toBeInTheDocument();

    await user.click(screen.getByRole('link', { name: 'Ana Rapora Dön' }));
    expect(window.location.pathname).toBe('/');
    expect(
      await screen.findByRole('heading', { level: 2, name: /Sepet Gezgini/i }, { timeout: 5000 })
    ).toBeInTheDocument();
  });
});
