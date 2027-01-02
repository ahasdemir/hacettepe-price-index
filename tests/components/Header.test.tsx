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
  pdfPeriod?: string | null;
  onOpenPdfReport?: () => void;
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
    onOpenPdfReport: vi.fn(),
    ...overrides,
  };

  render(<Header {...props} />);
  return props;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Header', () => {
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

  it('hides weight profile selector and in-page jump bar outside home page (including reports)', () => {
    const { rerender } = render(
      <Header
        activePage="reports"
        latestPeriod="2026-12"
        weightProfile="tuik_2026"
        showSurvey={false}
        onChangeWeightProfile={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateReports={vi.fn()}
        onNavigateSurvey={vi.fn()}
        onNavigateReferences={vi.fn()}
        onOpenPdfReport={vi.fn()}
      />
    );

    expect(screen.queryByRole('group', { name: 'Ağırlık profili seçimi' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Rapor içi hızlı geçiş' })).not.toBeInTheDocument();

    rerender(
      <Header
        activePage="references"
        latestPeriod="2026-12"
        weightProfile="student_budget"
        showSurvey={false}
        onChangeWeightProfile={vi.fn()}
        onNavigateHome={vi.fn()}
        onNavigateReports={vi.fn()}
        onNavigateSurvey={vi.fn()}
        onNavigateReferences={vi.fn()}
        onOpenPdfReport={vi.fn()}
      />
    );

    expect(screen.queryByRole('group', { name: 'Ağırlık profili seçimi' })).not.toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Rapor içi hızlı geçiş' })).not.toBeInTheDocument();
  });

  it('opens and closes mobile menu via toggle button and Escape key, and opens clean PDF route without calling window.print()', async () => {
    const user = userEvent.setup();
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const props = renderHeader({ showSurvey: true, weightProfile: 'tuik_2026' });

    // Desktop PDF Rapor link is clean without ?agirlik= even when home is viewing TÜİK 2026
    const desktopPdfLink = screen.getByRole('link', { name: /Editoryal PDF Bültenini Aç/i });
    expect(desktopPdfLink).toHaveAttribute('href', '/rapor/2026-12/pdf');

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

    // Re-open and test PDF Rapor link inside mobile menu (clean URL, no window.print)
    await user.click(screen.getByRole('button', { name: 'Gezinti menüsünü aç' }));
    const mobilePdfLink = within(
      screen.getByRole('navigation', { name: 'Mobil gezinti menüsü' })
    ).getByRole('link', { name: 'PDF Rapor' });
    expect(mobilePdfLink).toHaveAttribute('href', '/rapor/2026-12/pdf');
    await user.click(mobilePdfLink);
    expect(props.onOpenPdfReport).toHaveBeenCalledTimes(1);
    expect(printSpy).not.toHaveBeenCalled();
    expect(screen.queryByRole('navigation', { name: 'Mobil gezinti menüsü' })).not.toBeInTheDocument();

    // Clicking an in-page section link triggers onNavigateHome with hash
    const jumpNav = screen.getByRole('navigation', { name: 'Rapor içi hızlı geçiş' });
    await user.click(within(jumpNav).getByRole('link', { name: 'Sepet' }));
    expect(props.onNavigateHome).toHaveBeenCalledWith('#sepet-gezgini');
  });
});
