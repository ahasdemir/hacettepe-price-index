// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../../src/App';
import { resetReportClientCache } from '../../src/data/reportClient';

beforeEach(() => {
  resetReportClientCache();
  window.history.replaceState({}, '', '/');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockImplementation(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string' ? input : input.toString();
      if (url.endsWith('/api/survey')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ ok: true, eligible: false }),
        };
      }
      if (url.includes('/data/report-')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({ schemaVersion: 999, broken: true }),
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    })
  );
});

afterEach(() => {
  resetReportClientCache();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('App data validation failure', () => {
  it('renders a recoverable error card when precomputed report data fails validation', async () => {
    render(<App />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Rapor verisi doğrulanamadı/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /Unsupported report schemaVersion/i
    );
    expect(screen.getByRole('button', { name: 'Sayfayı Yenile' })).toBeInTheDocument();
  });

  it('keeps /anket unaffected even when report data payloads are invalid', async () => {
    window.history.replaceState({}, '', '/anket');
    render(<App />);

    expect(
      await screen.findByRole('heading', {
        level: 1,
        name: /Bu anket yalnızca Hacettepe kampüs ağından doldurulabilir/i,
      })
    ).toBeInTheDocument();
    expect(screen.queryByText(/Rapor verisi doğrulanamadı/i)).not.toBeInTheDocument();
  });
});
