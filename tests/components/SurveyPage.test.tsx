// @vitest-environment jsdom
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  SurveyPage,
  formatAmountInputDisplay,
  parseAmountInput,
} from '../../src/components/SurveyPage';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('SurveyPage helpers', () => {
  it('parses valid Turkish and plain numeric TRY amounts accurately', () => {
    expect(parseAmountInput('')).toBe(0);
    expect(parseAmountInput('   ')).toBe(0);
    expect(parseAmountInput('6500')).toBe(6500);
    expect(parseAmountInput('6.500')).toBe(6500);
    expect(parseAmountInput('12.500,50')).toBe(12500.5);
    expect(parseAmountInput('6 500')).toBe(6500);
    expect(parseAmountInput('150.50')).toBe(150.5);
    expect(parseAmountInput('0')).toBe(0);
  });

  it('rejects malformed or negative amounts as NaN', () => {
    expect(parseAmountInput('6.')).toBeNaN();
    expect(parseAmountInput('1.2.3')).toBeNaN();
    expect(parseAmountInput('-10')).toBeNaN();
    expect(parseAmountInput('12,345')).toBeNaN();
    expect(parseAmountInput('abc')).toBeNaN();
  });

  it('formats positive numeric values with Turkish grouping for display', () => {
    expect(formatAmountInputDisplay(0)).toBe('');
    expect(formatAmountInputDisplay(-5)).toBe('');
    expect(formatAmountInputDisplay(6500)).toBe('6.500');
    expect(formatAmountInputDisplay(1250.5)).toBe('1.250,50');
  });
});

describe('SurveyPage form validation & submission', () => {
  it('renders heading, progress bar, and all 9 expenditure inputs', () => {
    render(<SurveyPage onNavigateHome={vi.fn()} />);

    expect(
      screen.getByRole('heading', { level: 1, name: /Hacettepe öğrenci sepetini birlikte ölçelim/i })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Hacettepe anket örneklem ilerlemesi' })
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Konut ve Barınma')).toBeInTheDocument();
    expect(screen.getByLabelText('Gıda ve Market')).toBeInTheDocument();
    expect(screen.getByLabelText('Yemekhane, Lokanta ve Kafe')).toBeInTheDocument();
    expect(screen.getByLabelText('Ulaştırma')).toBeInTheDocument();
    expect(screen.getByLabelText('Giyim ve Ayakkabı')).toBeInTheDocument();
    expect(screen.getByLabelText('Eğitim ve Kampüs Hizmetleri')).toBeInTheDocument();
    expect(screen.getByLabelText('Bilgi ve İletişim')).toBeInTheDocument();
    expect(screen.getByLabelText('Spor, Dinlence ve Kültür')).toBeInTheDocument();
    expect(screen.getByLabelText('Alkollü İçecekler ve Tütün')).toBeInTheDocument();
  });

  it('flags invalid numeric input with aria-invalid and displays role="alert" on submit', async () => {
    const user = userEvent.setup();
    render(<SurveyPage onNavigateHome={vi.fn()} />);

    const barinmaInput = screen.getByLabelText('Konut ve Barınma');
    await user.type(barinmaInput, '6.');
    expect(barinmaInput).toHaveAttribute('aria-invalid', 'true');

    await user.click(screen.getByRole('button', { name: /Anonim Yanıtı Gönder/i }));

    const alerts = screen.getAllByRole('alert');
    expect(alerts.some((el) => /geçerli TL tutarları girin/i.test(el.textContent ?? ''))).toBe(true);
  });

  it('requires at least 3 active groups, valid total range, and KVKK consent before POSTing', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    render(<SurveyPage onNavigateHome={vi.fn()} />);

    const barinma = screen.getByLabelText('Konut ve Barınma');
    const gida = screen.getByLabelText('Gıda ve Market');
    const ulastirma = screen.getByLabelText('Ulaştırma');
    const submitBtn = screen.getByRole('button', { name: /Anonim Yanıtı Gönder/i });

    // Only 2 active groups -> MIN_GROUPS_REQUIRED
    await user.type(barinma, '100');
    await user.type(gida, '100');
    await user.click(submitBtn);
    expect(document.getElementById('survey-basket-error')).toHaveTextContent(
      /En az 3 farklı harcama grubunda/i
    );

    // 3 groups but total < 500 -> TOTAL_OUT_OF_RANGE
    await user.type(ulastirma, '100');
    await user.click(submitBtn);
    expect(document.getElementById('survey-basket-error')).toHaveTextContent(/500/i);

    // Valid amounts across 3 groups, but missing consent -> CONSENT_REQUIRED
    await user.clear(barinma);
    await user.type(barinma, '6500');
    await user.tab();
    expect(barinma).toHaveValue('6.500');

    await user.clear(gida);
    await user.type(gida, '4000');
    await user.clear(ulastirma);
    await user.type(ulastirma, '1200');

    await user.click(submitBtn);
    expect(document.getElementById('survey-consent-error')).toHaveTextContent(
      /onay kutusunu işaretlemelisiniz/i
    );
    expect(screen.getByRole('checkbox')).toHaveAttribute('aria-invalid', 'true');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('submits valid survey with optional demographics and renders confirmation screen', async () => {
    const user = userEvent.setup();
    const onNavigateHome = vi.fn();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: async () => ({
        ok: true,
        id: 'abcdef12-3456-7890-abcd-ef1234567890',
        submitted_at: '2026-12-31T10:00:00Z',
        shares: {
          barinma: 50,
          gida: 30,
          yemekhane_kafe: 0,
          ulastirma: 20,
          giyim: 0,
          egitim: 0,
          iletisim: 0,
          spor_kultur: 0,
          alkol_tutun: 0,
        },
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SurveyPage onNavigateHome={onNavigateHome} />);

    await user.type(screen.getByLabelText('Konut ve Barınma'), '5000');
    await user.type(screen.getByLabelText('Gıda ve Market'), '3000');
    await user.type(screen.getByLabelText('Ulaştırma'), '2000');

    // Toggle optional demographics
    const beytepeBtn = screen.getByRole('button', { name: 'Beytepe' });
    await user.click(beytepeBtn);
    expect(beytepeBtn).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: 'HÜ Yurt' }));
    await user.click(screen.getByRole('button', { name: 'Lisans' }));
    await user.click(screen.getByRole('button', { name: '2. Sınıf' }));

    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Anonim Yanıtı Gönder/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { level: 1, name: /Katkın için teşekkürler/i })
      ).toBeInTheDocument();
    });

    expect(screen.getByText('#abcdef12')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('/api/survey');
    expect(init.method).toBe('POST');
    const body = JSON.parse(String(init.body));
    expect(body.amounts.barinma).toBe(5000);
    expect(body.demographics).toEqual({
      campus: 'beytepe',
      housing: 'hu_yurt',
      degree: 'lisans',
      grade: '2',
    });

    await user.click(screen.getByRole('button', { name: /Rapor Sayfasına Dön/i }));
    expect(onNavigateHome).toHaveBeenCalledTimes(1);
  });

  it('shows retryable role="alert" on temporary server error while keeping entered inputs', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: false,
      status: 503,
      json: async () => ({
        ok: false,
        code: 'STORAGE_NOT_CONFIGURED',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<SurveyPage onNavigateHome={vi.fn()} />);

    await user.type(screen.getByLabelText('Konut ve Barınma'), '6000');
    await user.type(screen.getByLabelText('Gıda ve Market'), '3000');
    await user.type(screen.getByLabelText('Ulaştırma'), '1000');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Anonim Yanıtı Gönder/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/geçici olarak kullanılamıyor/i);
    expect(screen.getByRole('button', { name: /Tekrar Dene/i })).toBeInTheDocument();
    expect(screen.getByLabelText('Konut ve Barınma')).toHaveValue('6.000');
  });

  it('shows retryable role="alert" when fetch rejects with a network error', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Network failure')));

    render(<SurveyPage onNavigateHome={vi.fn()} />);

    await user.type(screen.getByLabelText('Konut ve Barınma'), '5000');
    await user.type(screen.getByLabelText('Gıda ve Market'), '3000');
    await user.type(screen.getByLabelText('Ulaştırma'), '1000');
    await user.click(screen.getByRole('checkbox'));
    await user.click(screen.getByRole('button', { name: /Anonim Yanıtı Gönder/i }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(/Sunucuya ulaşılamadı/i);
    expect(screen.getByRole('button', { name: /Tekrar Dene/i })).toBeInTheDocument();
  });

  it('clears form inputs when Temizle button is clicked', async () => {
    const user = userEvent.setup();
    render(<SurveyPage onNavigateHome={vi.fn()} />);

    const gidaInput = screen.getByLabelText('Gıda ve Market');
    await user.type(gidaInput, '2500');
    expect(gidaInput).toHaveValue('2500');

    await user.click(screen.getByRole('button', { name: /Temizle/i }));
    expect(gidaInput).toHaveValue('');
  });
});
