// @vitest-environment jsdom
import { render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../src/data/indexEngine', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/data/indexEngine')>();
  return {
    ...actual,
    computeIndexReport: () => {
      throw new Error('prices dataset failed schema validation');
    },
  };
});

import App from '../../src/App';

beforeEach(() => {
  window.history.replaceState({}, '', '/');
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({ ok: true, eligible: false }),
    })
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.history.replaceState({}, '', '/');
});

describe('App data validation failure', () => {
  it('renders a recoverable error card when report data fails validation', async () => {
    render(<App />);

    expect(
      await screen.findByRole('heading', { level: 1, name: /Rapor verisi doğrulanamadı/i })
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(
      /prices dataset failed schema validation/i
    );
    expect(screen.getByRole('button', { name: 'Sayfayı Yenile' })).toBeInTheDocument();
  });
});
