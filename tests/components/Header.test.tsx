// @vitest-environment jsdom
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Header } from '../../src/components/Header';
import type { AppPage } from '../../src/App';
import type { WeightProfileId } from '../../src/types';

function renderHeader(overrides: Partial<{
  activePage: AppPage;
  latestPeriod: string;
  weightProfile: WeightProfileId;
  showSurvey: boolean;
  onChangeWeightProfile: (profile: WeightProfileId) => void;
  onNavigateHome: (sectionHash?: string) => void;
  onNavigateReports: () => void;
  onNavigateSurvey: () => void;
  onNavigateReferences: () => void;
}> = {}) {
  const props = {
    activePage: 'home' as AppPage,
    latestPeriod: '2026-12',
    weightProfile: 'student_budget' as WeightProfileId,
    showSurvey: false,
    onChangeWeightProfile: vi.fn(),
    onNavigateHome: vi.fn(),
    onNavigateReports: vi.fn(),
    onNavigateSurvey: vi.fn(),
    onNavigateReferences: vi.fn(),
    ...overrides,
  };

  render(<Header {...props} />);
  return props;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Header', () => {
  it('dismisses the mobile menu on an outside click without taking focus back', async () => {
    const user = userEvent.setup();
    renderHeader();
    render(<button>Outside</button>);
    const toggle = screen.getByRole('button', { name: 'Gezinti menüsünü aç' });
    await user.click(toggle);
    await user.click(screen.getByRole('navigation', { name: 'Mobil gezinti menüsü' }));
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const outside = screen.getByRole('button', { name: 'Outside' });
    await user.click(outside);
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(outside).toHaveFocus();
  });

  it('renders brand link, desktop nav links, and conditionally displays Harcama Anketi', () => {
    renderHeader({ showSurvey: false });

    expect(screen.getByRole('link', { name: 'hütüfe Ana Sayfa' })).toBeInTheDocument();
    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    expect(within(desktopNav).getByRole('link', { name: 'Genel Rapor' })).toHaveAttribute(
      'aria-current',
      'page'
    );
    expect(within(desktopNav).getByRole('link', { name: 'Referanslar' })).toBeInTheDocument();
    expect(within(desktopNav).queryByRole('link', { name: 'Harcama Anketi' })).not.toBeInTheDocument();
  });

  it('shows Harcama Anketi link when showSurvey is true and invokes navigation callbacks', async () => {
    const user = userEvent.setup();
    const props = renderHeader({ showSurvey: true });

    const desktopNav = screen.getByRole('navigation', { name: 'Sayfa gezintisi' });
    const reportsLink = within(desktopNav).getByRole('link', { name: 'Aylık Raporlar' });
    const surveyLink = within(desktopNav).getByRole('link', { name: 'Harcama Anketi' });
    const refsLink = within(desktopNav).getByRole('link', { name: 'Referanslar' });

    await user.click(reportsLink);
    expect(props.onNavigateReports).toHaveBeenCalledTimes(1);

    await user.click(surveyLink);
    expect(props.onNavigateSurvey).toHaveBeenCalledTimes(1);

    await user.click(refsLink);
    expect(props.onNavigateReferences).toHaveBeenCalledTimes(1);
  });

  it('toggles weight profile between Öğrenci and TÜİK 2026 on home page only', async () => {
    const user = userEvent.setup();
    const props = renderHeader({ activePage: 'home', weightProfile: 'student_budget' });

    const profileGroup = screen.getByRole('group', { name: 'Ağırlık profili seçimi' });
    const studentBtn = within(profileGroup).getByRole('button', { name: 'Öğrenci' });
    const tuikBtn = within(profileGroup).getByRole('button', { name: 'TÜİK 2026' });

    expect(studentBtn).toHaveAttribute('aria-pressed', 'true');
    expect(tuikBtn).toHaveAttribute('aria-pressed', 'false');

    await user.click(tuikBtn);
    expect(props.onChangeWeightProfile).toHaveBeenCalledWith('tuik_2026');

    await user.click(studentBtn);
    expect(props.onChangeWeightProfile).toHaveBeenCalledWith('student_budget');
  });

  it('hides weight profile selector and in-page jump bar outside home page', () => {
    renderHeader({ activePage: 'references' });

    expect(screen.queryByRole('group', { name: 'Ağırlık profili seçimi' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Rapor içi hızlı geçiş' })).not.toBeInTheDocument();
  });

  it('opens and closes mobile menu via toggle button and Escape key, and triggers print', async () => {
    const user = userEvent.setup();
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const props = renderHeader({ showSurvey: true });

    const toggleBtn = screen.getByRole('button', { name: 'Gezinti menüsünü aç' });
    expect(toggleBtn).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('navigation', { name: 'Mobil gezinti menüsü' })).not.toBeInTheDocument();

    await user.click(toggleBtn);
    expect(screen.getByRole('button', { name: 'Gezinti menüsünü kapat' })).toHaveAttribute(
      'aria-expanded',
      'true'
    );

    const mobileNav = screen.getByRole('navigation', { name: 'Mobil gezinti menüsü' });
    expect(within(mobileNav).getByRole('link', { name: 'Harcama Anketi' })).toBeInTheDocument();
    expect(within(mobileNav).getByRole('link', { name: 'Aylık' })).toBeInTheDocument();

    // Pressing Escape closes the mobile drawer
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('navigation', { name: 'Mobil gezinti menüsü' })).not.toBeInTheDocument();

    // Re-open and test PDF print button inside mobile menu
    await user.click(screen.getByRole('button', { name: 'Gezinti menüsünü aç' }));
    await user.click(screen.getByRole('button', { name: 'PDF Yazdır' }));
    expect(printSpy).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('navigation', { name: 'Mobil gezinti menüsü' })).not.toBeInTheDocument();

    // Clicking an in-page section link triggers onNavigateHome with hash
    const jumpNav = screen.getByRole('navigation', { name: 'Rapor içi hızlı geçiş' });
    await user.click(within(jumpNav).getByRole('link', { name: 'Sepet' }));
    expect(props.onNavigateHome).toHaveBeenCalledWith('#sepet-gezgini');
  });
});
